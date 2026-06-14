# Locale-Based Content Review Queue — Design

**Date:** 2026-06-14
**Status:** Approved

## 1. Overview

A backend service (plus lightweight frontend) for a content review platform.
Review tickets are tagged with a **locale** (`west_coast`, `east_coast`,
`midwest`, `south`). Reviewers authenticate against a locale and may browse,
**reserve** (lease for 20 minutes), and **confirm** tickets within their own
locale. Unconfirmed reservations auto-release back into the queue.

The system is a **lease-based soft-reservation queue**: a ticket is leased to a
reviewer for a 20-minute TTL, committed via `confirm`, and reclaimed by a reaper
job — with **lazy expiry as the correctness floor**.

## 2. Stack

- **Monorepo:** pnpm workspaces.
  - `apps/backend` — NestJS + TypeScript (Express adapter), Drizzle ORM.
  - `apps/frontend` — React + Vite SPA (served by nginx in Docker).
  - `packages/shared` — `@crq/shared`: DTOs, SSE event types, locale union,
    shared across backend and frontend so type drift fails at compile time.
- **Postgres** — source of truth (reviewers, tickets, reservations, reservation_logs).
- **Redis** — disposable accelerator: caches available-ticket lists per locale,
  per-reviewer rate limiting. **Never load-bearing for correctness.**
- **Auth:** stateless JWT (carries reviewer id + locale).
- **Real-time:** Server-Sent Events (SSE) per locale.
- **Scheduler:** in-process `@nestjs/schedule` sweeper (idempotent).

Everything runs via a single `docker-compose up` (backend, frontend, postgres, redis).

### Module layout (NestJS)

- `AuthModule` — login, JWT issue/verify, `JwtAuthGuard`.
- `TicketsModule` — browse/reserve/confirm endpoints, availability logic.
- `ReservationsModule` — reservation lifecycle, atomic acquire, `transition()` chokepoint.
- `SchedulerModule` — the sweeper cron.
- `MetricsModule` — `/metrics`.
- `EventsModule` — SSE stream.
- `DatabaseModule` / `RedisModule` — shared providers.
- `SeedModule` — startup seeding.

## 3. Core Mechanism — Why Postgres Is the Source of Truth

Availability is **computed, never stored**. The reservation row stores a fixed
`expires_at`; once written it never needs updating. A ticket is available iff:

```
status = 'active'
AND locale = :reviewerLocale
AND NOT EXISTS (held reservation on it WHERE expires_at > now())
```

This makes the system **correct at rest** — even if Redis dies and the sweeper
never runs, an expired hold is invisible to availability automatically. Tickets
never leak.

### Three layers, distinct jobs

1. **Lazy correctness (safety net).** Availability and reserve both filter on
   `expires_at > now()`. The floor: correct even if all background work stops.
2. **Atomic acquire (the lock).** "One reviewer per ticket" is guaranteed by a
   **partial unique index** `UNIQUE (ticket_id) WHERE status = 'held'`, not by
   app code and not by a distributed lock. Concurrent reserves: one commits, the
   other hits the constraint → clean 409.
3. **Active sweeper (housekeeping).** A 30s cron flips stale `held → released`
   so the stored `status` column stays fresh for accurate metrics — **not** for
   correctness or availability (both handled by the lazy `expires_at` filter).

**Rejected alternative:** Redis-TTL-expiry-fires-an-event-that-frees-the-ticket.
Keyspace notifications are best-effort pub/sub: a dropped event (service restart,
disconnect) leaks the ticket permanently, expiry timing is lazy/imprecise, and it
creates two sources of truth. Redis is therefore used only as an accelerator
(cache, rate limit, optional real-time nudge), never for correctness.

## 4. Data Model (Postgres via Drizzle)

### reviewers
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| reviewer_id | text UNIQUE | public login id, e.g. `rev_west_01` |
| locale | enum | west_coast \| east_coast \| midwest \| south |
| created_at | timestamptz | |

### tickets
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| locale | enum | scoping dimension |
| title / body | text | seeded content |
| status | enum | active \| completed |
| created_at | timestamptz | |
| index | | (locale, status) — hot browse query |

### reservations
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| ticket_id | uuid FK → tickets | |
| reviewer_id | uuid FK → reviewers | |
| status | enum | held \| confirmed \| released |
| expires_at | timestamptz | held_at + 20min; lease deadline |
| held_at / confirmed_at / released_at | timestamptz | lifecycle audit |
| **partial unique index** | | UNIQUE (ticket_id) WHERE status='held' — the atomic lock |

### reservation_logs (append-only audit)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| reservation_id | uuid FK → reservations | |
| ticket_id | uuid FK → tickets | denormalized for queries |
| reviewer_id | uuid FK → reviewers | |
| from_status | enum (nullable) | null on first insert |
| to_status | enum | held \| confirmed \| released |
| reason | enum | reserve \| confirm \| expired_sweep |
| created_at | timestamptz default now() | |

**Audit logging is application-level**, written in-transaction through a single
`ReservationsService.transition()` chokepoint that every status change (reserve,
confirm, sweep) funnels through. This guarantees no gaps via design (one code
path) while keeping the rich `reason` field — which a SQL trigger handles poorly —
and avoids ORM/raw-SQL split-brain. Roadmap: an `AFTER UPDATE` trigger could be
added later as defense-in-depth against out-of-band writes.

## 5. API Contract

All ticket routes behind `JwtAuthGuard`; **locale comes from the token, never
client input.** Response envelope: `{ data, error: null }` / `{ data: null,
error: { code, message } }`.

| Method & Route | Purpose | Notes |
|---|---|---|
| POST /auth/login | `{ reviewer_id, locale }` → `{ token }` | Issues JWT (reviewer.id + locale). Reviewer upserted if new. |
| GET /tickets/available | List claimable tickets for token's locale | Cache → computed query. Excludes held-and-unexpired. |
| POST /tickets/:id/reserve | Atomically lease for 20 min | 409 if held / 403 wrong locale / 404 not active. Returns `{ reservation, expires_at }`. |
| POST /tickets/:id/confirm | Commit the active lease | 410 if lease expired, 403 if not owned. Sets confirmed. |
| GET /metrics | Queue health | Counts from stored `status` column (kept fresh by 30s sweep). |
| GET /events?locale=… | SSE stream | Pushes ticket.reserved/confirmed/released to locale clients. |

## 6. Flows

### Reserve (concurrency-critical)
```
ReservationsService.reserve(ticketId, reviewer)
  BEGIN TX
  1. Load ticket FOR UPDATE; assert active AND locale===reviewer.locale (else 403/404)
  2. INSERT reservation (held, expires_at = now()+20min)
       ↳ partial unique index rejects concurrent 2nd writer → 409
  3. transition() writes reservation_logs (null → held, reason='reserve')
  COMMIT
  4. Invalidate Redis cache for locale
  5. Emit SSE ticket.reserved to locale
```

### Confirm
Load caller's `held` reservation; assert `expires_at > now()` (else **410 Gone**)
and ownership; `transition(held → confirmed, reason='confirm')`; invalidate cache;
emit `ticket.confirmed`.

### Auto-release (sweeper, every 30s)
Set-based `UPDATE` of `held` rows where `expires_at < now()` →
`transition(held → released, reason='expired_sweep')`; emit `ticket.released` +
cache invalidation per affected locale. Idempotent.

**Re-queue visibility is lazy and instant, independent of the sweep.** A ticket
reappears in `available` the moment its lease expires, because the availability
query filters `expires_at > now()` (the correctness floor) — *not* when the sweep
runs. The 30s sweep's only job is keeping the stored `status` column fresh so the
metrics counts are accurate; it is never load-bearing for correctness or
availability.

## 6a. SSE Mechanics

SSE is one long-lived HTTP GET (`GET /events?locale=…`) that stays open and
streams `text/event-stream` frames. The browser's native `EventSource`
auto-reconnects on drop (the reason we chose SSE over WebSockets — the client
never pushes).

**Registry:** `EventsService` holds `Map<Locale, Subject<MessageEvent>>` — exactly
one RxJS Subject per locale (4 total). It does **not** track individual reviewers.

**Connect:** the `@Sse('events')` controller returns the locale's Subject as an
Observable. NestJS subscribes that HTTP connection to it — RxJS adds it to the
Subject's internal subscriber list, and each emitted value is auto-written to that
browser as an SSE frame. Returning the Observable *is* the registration.

**Emit:** after a reserve/confirm/sweep **commits**, the service calls
`events.emit(locale, type, data)` → `subject.next(...)` → RxJS fans the value to
every browser subscribed to that locale's Subject. Other locales' Subjects are
untouched — that is how locale scoping works. Emit happens **after** commit, never
inside the transaction (a rolled-back tx must not announce a phantom event).

**Disconnect:** browser closes → NestJS unsubscribes → RxJS drops it from the
list. No manual cleanup.

**Re-sync:** on connect/reconnect the client also does a normal
`GET /tickets/available`. SSE is the live nudge; REST is the source of truth, so a
missed event during a disconnect self-heals on the next fetch.

**nginx:** set `X-Accel-Buffering: no` on the SSE response and `proxy_buffering
off` for that route, else nginx batches frames and kills the live feel.

**Single-instance by design.** The Subject registry lives in one process's memory,
so a reserve on one replica can't notify SSE clients connected to another replica.
Correct for this assignment (one backend container). Roadmap: back the fan-out
with Redis pub/sub — services PUBLISH to a locale channel, every replica SUBSCRIBEs
and forwards to its local SSE clients.

## 7. Cross-Cutting

- **Metrics:** counts read from the stored `status` column (active, held,
  confirmed, released, available-per-locale). Accurate because the 30s sweep
  keeps `status` fresh — at most ~30s of lag on expired-but-not-yet-swept holds.
- **Redis:** `available:{locale}` cache (short TTL, invalidated on every
  transition); `ratelimit:{reviewerId}` via INCR+TTL on reserve.
- **Errors:** global exception filter → consistent envelope; 409 taken, 410 lease
  expired, 403 wrong locale.

## 8. Testing

- **Unit:** `transition()` state machine; availability computation; sweeper query.
- **Integration (core):** concurrent double-reserve → exactly one 409;
  confirm-after-expiry → 410; expired hold re-appears in available; sweeper
  re-queues. Time controlled via injected clock / inserting reservations with
  past `expires_at` so expiry is testable without waiting 20 min.

## 9. Ingestion Strategy

Seed script on startup (`SeedModule`): idempotently inserts N tickets across the
4 locales into Postgres at boot. Deterministic, easy to demo continuous supply.

## 10. Roadmap

- Extract sweeper into a dedicated worker / k8s CronJob guarded by a Postgres
  advisory lock when scaling to N API replicas.
- Read replicas for browse traffic; locale sharding (reads are already
  locale-partitioned).
- `AFTER UPDATE` trigger as audit backstop.
- WebSockets if bidirectional client interaction is ever needed.

## 11. Docker / Monorepo Note

Build context is the **repo root** (needs `pnpm-workspace.yaml`, lockfile, and
`packages/shared`). Per-app Dockerfiles referenced via `dockerfile:` in compose.
Multi-stage: base stage installs workspace with `--frozen-lockfile`, then per-app
build stages filtered via `pnpm deploy --filter` to keep images lean.

## 12. LLM Usage Note (for README)

Architecture and design decisions were driven interactively; document where any
code was generated wholesale vs. authored, per assignment instructions.
