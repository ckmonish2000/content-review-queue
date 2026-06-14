# Content Review Queue

A lease-based, locale-scoped content review queue. Reviewers authenticate with a reviewer ID and locale, browse a list of tickets scoped to their locale, reserve a ticket for a 20-minute exclusive lease, and confirm it once the review is complete. Tickets whose leases expire without confirmation are automatically released back into the queue, ensuring no ticket is permanently blocked by an abandoned session.

---

## Architecture

```
pnpm monorepo
├── packages/shared        – shared TypeScript types and DTOs (dual CJS/ESM build)
├── apps/backend           – NestJS + Express API server
└── apps/frontend          – React + Vite single-page application
```

**Backend data layer**

| Concern | Technology | Role |
|---|---|---|
| Primary store | Postgres 16 (Drizzle ORM) | Source of truth for all ticket and reservation state |
| Cache / rate-limit | Redis 7 | Disposable accelerator (available-list TTL 5s, per-reviewer reserve rate limit). Never authoritative |
| Migrations | drizzle-kit + migrate-on-boot | Runs `apps/backend/drizzle/*.sql` before the server accepts connections |
| Sweeper | `@nestjs/schedule` (30 s) | Housekeeping – flips expired `held` rows to `released` so `/metrics` counts stay accurate |
| SSE | Per-locale RxJS Subjects | Real-time availability updates; emitted after commit; browser `EventSource` auto-reconnects |
| Auth | Stateless JWT | Carries `reviewer_id` and `locale`; locale scoping enforced from the token, never client input |

---

## Setup & Run

### Prerequisites

- Docker and Docker Compose (v2)

### Full stack (Docker)

```bash
docker compose up --build
```

- Frontend: http://localhost:8080
- API: http://localhost:3000

On first boot the backend runs Drizzle migrations then seeds **32 tickets** (8 per locale × 4 locales: `west_coast`, `east_coast`, `midwest`, `south`). Seeding is idempotent – re-starting the container does not duplicate tickets.

### Local dev (without Docker)

```bash
# 1. Install all workspace dependencies
pnpm install

# 2. Bring up Postgres and Redis only
docker compose up -d postgres redis

# 3. Run DB migrations
pnpm --filter @crq/backend db:migrate

# 4. Start backend and frontend dev servers (separate terminals)
pnpm --filter @crq/backend start:dev
pnpm --filter @crq/frontend dev
```

---

## Ticket Ingestion Strategy

Tickets are seeded on application boot via `SeedService` (`OnApplicationBootstrap`). The service checks whether tickets already exist for each locale and skips if they do (idempotent). Each locale gets 8 tickets; the content is deterministic placeholder text.

**Why seed-on-startup?**

- Deterministic and self-contained – no external fixture file, no manual step.
- Easy to demo a "continuous supply" by adjusting `SEED_TICKETS_PER_LOCALE`.
- Simple to reset: drop the DB, restart, and get a clean slate.

**Alternatives considered but not chosen**

| Alternative | Why not chosen |
|---|---|
| Filesystem JSON load | Requires bundling a fixture file and a loader path; more moving parts |
| Continuous generator (cron) | Useful for a live system but unnecessary complexity for a demo |
| HTTP seed endpoint | Requires a separate bootstrap call; easy to forget |

---

## API Reference

### Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/auth/login` | None | Issue a JWT for a reviewer + locale |
| `GET` | `/tickets/available` | Bearer JWT | List available tickets for the reviewer's locale |
| `POST` | `/tickets/:id/reserve` | Bearer JWT | Acquire a 20-minute exclusive lease |
| `POST` | `/tickets/:id/confirm` | Bearer JWT | Mark a held ticket as confirmed |
| `GET` | `/metrics` | None | Aggregate counts by status |
| `GET` | `/events?locale=…` | None | SSE stream of availability changes |

**Locales:** `west_coast`, `east_coast`, `midwest`, `south`

### curl walkthrough

```bash
# 1. Login – captures token into $TOKEN
TOKEN=$(curl -s localhost:3000/auth/login \
  -H 'content-type: application/json' \
  -d '{"reviewer_id":"rev_west_01","locale":"west_coast"}' \
  | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["token"])')

# 2. Browse available tickets for your locale
curl -s localhost:3000/tickets/available \
  -H "authorization: Bearer $TOKEN"

# 3. Reserve a ticket (replace <TICKET_ID> with an id from the list above)
curl -s -X POST localhost:3000/tickets/<TICKET_ID>/reserve \
  -H "authorization: Bearer $TOKEN"

# 4. Confirm the reservation within the 20-minute lease
curl -s -X POST localhost:3000/tickets/<TICKET_ID>/confirm \
  -H "authorization: Bearer $TOKEN"

# 5. Check aggregate metrics
curl -s localhost:3000/metrics

# 6. Open an SSE stream for live updates
curl -N localhost:3000/events?locale=west_coast
```

**Response envelope** – all responses follow `{ "data": … }` on success or `{ "error": { "code": "…", "message": "…" } }` on failure.

**Status codes of note**

| Code | Meaning |
|---|---|
| 201 | Reserve or confirm succeeded |
| 403 | Ticket belongs to a different locale |
| 409 | Ticket already held by another reviewer |
| 410 | Confirm attempted after lease expired |
| 429 | Reserve rate limit exceeded (30 req / min per reviewer) |

---

## Key Design Decisions

### Lease-based soft reservation

Postgres is the single source of truth. A reservation is a row update that sets `status = 'held'` and `expires_at = now() + LEASE_MINUTES`. There are no hard locks between requests; the lock lives in the data.

### Atomic double-reserve prevention

Two mechanisms stack:

1. **`SELECT FOR UPDATE`** on the ticket row inside a transaction – serialises concurrent readers.
2. **Partial unique index** `UNIQUE (ticket_id) WHERE status = 'held'` – if two transactions commit simultaneously despite the row-lock, the index guarantees only one succeeds; the other gets a Postgres `23505` unique-violation, translated to HTTP 409.

### Lazy availability (correctness without the sweeper)

The availability query filters `expires_at > now()`. A ticket re-appears in the queue the instant its lease expires, regardless of whether the 30-second sweeper has run. This means the sweeper is *not* load-bearing for correctness.

### 30-second in-process sweeper (housekeeping only)

`@nestjs/schedule` runs a task every 30 seconds that flips all `held` rows whose `expires_at` has passed to `released`. Its sole purpose is to keep the `status` column fresh so `/metrics` counts accurately reflect reality (within ~30 s). It is idempotent and safe to disable without affecting reservation correctness.

### Application-level audit log

Every state transition (`reserve`, `confirm`, sweep) funnels through a single `transition()` helper that writes an audit record *inside the same Postgres transaction*. This was chosen over a SQL trigger because:

- The application can attach a structured `reason` field (e.g. `"expired"`, `"confirmed"`, `"user_request"`).
- Keeping all write logic in one place avoids a split-brain between ORM-managed rows and trigger-managed audit rows.

### Redis as a disposable accelerator

Redis holds two things:

- A 5-second TTL cache of the available-ticket list (reduces Postgres read load on `/tickets/available`).
- A per-reviewer sliding-window rate limit on `/tickets/:id/reserve` (30 req/min).

Redis is never authoritative. If Redis is unavailable the application falls back to direct Postgres reads and allows reserve requests through.

### SSE architecture

Each locale has a dedicated RxJS `Subject`. When a reservation or confirmation commits, the subject emits an event *after* the transaction commits (not inside it). The browser `EventSource` auto-reconnects on drop. The frontend treats `/tickets/available` (REST) as the source of truth and re-fetches it on every SSE event – the SSE is a trigger, not a data carrier.

### Stateless JWT auth

Login upserts a reviewer row and issues a JWT containing `reviewer_id` and `locale`. The locale in the token is the authoritative source – all ticket queries and ownership checks read from `req.user.locale`, never from client-supplied query parameters.

---

## Assumptions & Trade-offs

| Item | Detail |
|---|---|
| Single backend instance | The SSE Subject registry is in-process. A second replica would not receive events emitted by the first. Multi-replica SSE requires Redis pub/sub fan-out (see Roadmap). |
| Drizzle-kit partial index | `drizzle-kit 0.21` does not emit the `WHERE "status" = 'held'` clause in generated SQL. The migration file `apps/backend/drizzle/0000_*.sql` was **hand-patched** to add that clause. If you re-run `db:generate`, re-apply that clause manually (or upgrade to a drizzle-kit version that supports it). |
| Simulated auth | Login accepts any `reviewer_id` string with no password. Suitable for a demo; a real system would verify credentials. |
| SEED_TICKETS_PER_LOCALE | Defaults to 8 (32 total). Raise the env var to stress-test concurrency without changing code. |
| Sweep cadence | `/metrics` counts can lag by up to 30 seconds for the `released` bucket. Acceptable for a dashboard; not acceptable for billing-grade accuracy. |

---

## Roadmap

- **Multi-replica SSE** – replace in-process RxJS Subjects with a Redis pub/sub channel; each replica subscribes and fans out to its local SSE clients.
- **Sweeper isolation** – move the expiry sweep to a dedicated worker process or a Kubernetes CronJob guarded by a Postgres advisory lock so only one sweeper runs across replicas.
- **Read replicas** – route `/tickets/available` reads to a Postgres read replica; keep writes on the primary.
- **Locale sharding** – partition ticket tables by locale for independent scalability.
- **Audit backstop** – add an `AFTER UPDATE` Postgres trigger as a backstop to catch any state change that bypasses the application layer.
- **WebSockets** – upgrade from SSE to WebSockets if bidirectional communication (e.g., reviewer-to-reviewer messaging) is needed.
- **Upgrade drizzle-kit** – once a version natively supports partial unique indexes, remove the hand-patch from the migration file.

---

## Testing

### Unit tests

Run the backend unit test suite (transition logic, availability predicate, sweeper, auth, events):

```bash
pnpm --filter @crq/backend exec jest
```

### End-to-end (integration) tests

The e2e suite requires a live Postgres and Redis. Bring them up first, then run:

```bash
docker compose up -d postgres redis
pnpm --filter @crq/backend test:e2e
```

**Test coverage:**

| Test | What it verifies |
|---|---|
| Concurrent double-reserve | Two reviewers race to reserve the same ticket; exactly one gets 201, the other 409 |
| Locale scoping | An east-coast reviewer attempting to reserve a west-coast ticket gets 403 |
| Confirm after expiry | Advancing the `MutableClock` by 21 minutes and confirming returns 410; the ticket re-appears in the available list (lazy re-queue) |
| Confirm within lease | Confirming inside the 20-minute window returns 201; the ticket disappears from the available list |

The e2e suite uses a `MutableClock` injected via NestJS `overrideProvider` to advance time programmatically without sleeping. This tests lease expiry in milliseconds rather than waiting 20 real minutes.

**Known caveat:** the four tests share one seeded database and the available-ticket cache has a 5-second Redis TTL. `firstAvailable()` picks the first ticket from the list, which could collide across tests if the cache is stale or two tests grab the same ticket. Running against a fresh DB (as the CI pipeline does) eliminates this risk.

---

## LLM Usage Note

The architecture, design decisions, and implementation plan for this project were developed interactively with an LLM (Claude) acting as a pair programmer. Code was generated from a detailed specification and plan, then reviewed task-by-task. Every technical decision documented here reflects a deliberate choice the developer can explain and justify independently.

---

> Walkthrough video: _(add Loom link here)_
