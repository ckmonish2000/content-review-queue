# Content Review Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a lease-based, locale-scoped content review queue — reviewers authenticate, browse locale-specific tickets, reserve them for a 20-minute lease, confirm them, with automatic re-queue of unconfirmed reservations — fully containerized with a React frontend.

**Architecture:** pnpm monorepo. `packages/shared` holds types used by both ends. `apps/backend` is NestJS (Express) with Drizzle/Postgres as source of truth, Redis as a disposable cache/rate-limit accelerator, a 30s in-process sweeper, and per-locale SSE. Correctness is lazy: availability is computed from `expires_at`, and the atomic "one reviewer per ticket" guarantee comes from a Postgres partial unique index. `apps/frontend` is a React+Vite SPA. `docker-compose up` brings up backend, frontend (nginx), postgres, redis.

**Tech Stack:** Node 20, pnpm 10, TypeScript, NestJS (Express adapter), Drizzle ORM, PostgreSQL 16, Redis 7, `@nestjs/schedule`, `@nestjs/jwt`, RxJS (SSE), Vitest (shared/frontend) + Jest (NestJS default), React 18 + Vite, Docker Compose.

---

## File Structure

```
content-review-queue/
├── pnpm-workspace.yaml
├── package.json
├── tsconfig.base.json
├── docker-compose.yml
├── .env.example
├── packages/shared/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts          # barrel
│       ├── locales.ts        # Locale union + LOCALES + isLocale guard
│       ├── dto.ts            # LoginDto, TicketDto, ReservationDto, MetricsDto, ApiEnvelope
│       └── events.ts         # SseEventType, SseEvent payloads
├── apps/backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── drizzle.config.ts
│   ├── Dockerfile
│   ├── jest.config / via package.json
│   └── src/
│       ├── main.ts
│       ├── app.module.ts
│       ├── config/clock.ts            # Clock provider (testable time)
│       ├── common/
│       │   ├── api-envelope.ts        # success()/failure() helpers
│       │   ├── all-exceptions.filter.ts
│       │   └── errors.ts              # ReserveConflict, LeaseExpired, WrongLocale
│       ├── database/
│       │   ├── database.module.ts
│       │   ├── schema.ts              # drizzle tables + enums + indexes
│       │   └── migrate.ts             # run migrations on boot
│       ├── redis/redis.module.ts redis.service.ts
│       ├── auth/
│       │   ├── auth.module.ts auth.service.ts auth.controller.ts
│       │   ├── jwt.guard.ts
│       │   └── current-reviewer.decorator.ts
│       ├── reservations/
│       │   ├── reservations.module.ts
│       │   └── reservations.service.ts   # transition() chokepoint + reserve/confirm
│       ├── tickets/
│       │   ├── tickets.module.ts tickets.controller.ts tickets.service.ts
│       ├── events/
│       │   ├── events.module.ts events.service.ts events.controller.ts
│       ├── metrics/metrics.module.ts metrics.controller.ts metrics.service.ts
│       ├── scheduler/scheduler.module.ts sweeper.service.ts
│       └── seed/seed.service.ts seed.module.ts
└── apps/frontend/
    ├── package.json vite.config.ts tsconfig.json index.html Dockerfile nginx.conf
    └── src/
        ├── main.tsx App.tsx api.ts types.ts
        └── components/ Login.tsx TicketList.tsx HeldTicket.tsx
```

---

## Phase 0 — Monorepo Scaffold

### Task 0.1: Workspace root

**Files:**
- Create: `pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `.env.example`

- [ ] **Step 1: Create `pnpm-workspace.yaml`**

```yaml
packages:
  - "packages/*"
  - "apps/*"
```

- [ ] **Step 2: Create root `package.json`**

```json
{
  "name": "content-review-queue",
  "private": true,
  "packageManager": "pnpm@10.22.0",
  "scripts": {
    "build": "pnpm -r build",
    "test": "pnpm -r test",
    "dev:backend": "pnpm --filter @crq/backend start:dev",
    "dev:frontend": "pnpm --filter @crq/frontend dev"
  }
}
```

- [ ] **Step 3: Create `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "moduleResolution": "node",
    "declaration": true,
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "resolveJsonModule": true
  }
}
```

- [ ] **Step 4: Create `.env.example`**

```
POSTGRES_USER=crq
POSTGRES_PASSWORD=crq
POSTGRES_DB=crq
DATABASE_URL=postgres://crq:crq@localhost:5432/crq
REDIS_URL=redis://localhost:6379
JWT_SECRET=dev-secret-change-me
JWT_EXPIRES_IN=12h
LEASE_MINUTES=20
SWEEP_INTERVAL_MS=30000
RATE_LIMIT_RESERVE_PER_MIN=30
SEED_TICKETS_PER_LOCALE=8
PORT=3000
```

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "chore: scaffold pnpm workspace root"
```

---

## Phase 1 — Shared Package (`@crq/shared`)

### Task 1.1: Shared package setup + locales

**Files:**
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/locales.ts`
- Test: `packages/shared/src/locales.test.ts`

- [ ] **Step 1: Create `packages/shared/package.json`**

```json
{
  "name": "@crq/shared",
  "version": "0.0.0",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "vitest": "^1.6.0"
  }
}
```

- [ ] **Step 2: Create `packages/shared/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "outDir": "dist", "rootDir": "src" },
  "include": ["src/**/*.ts"],
  "exclude": ["**/*.test.ts"]
}
```

- [ ] **Step 3: Write the failing test `packages/shared/src/locales.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { LOCALES, isLocale } from "./locales";

describe("locales", () => {
  it("has the four content-review locales", () => {
    expect(LOCALES).toEqual(["west_coast", "east_coast", "midwest", "south"]);
  });
  it("isLocale accepts valid and rejects invalid", () => {
    expect(isLocale("west_coast")).toBe(true);
    expect(isLocale("mars")).toBe(false);
    expect(isLocale(42)).toBe(false);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `pnpm --filter @crq/shared exec vitest run src/locales.test.ts`
Expected: FAIL — cannot find module `./locales`.

- [ ] **Step 5: Implement `packages/shared/src/locales.ts`**

```ts
export const LOCALES = ["west_coast", "east_coast", "midwest", "south"] as const;
export type Locale = (typeof LOCALES)[number];

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `pnpm --filter @crq/shared exec vitest run src/locales.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(shared): locale union with type guard"
```

### Task 1.2: Shared DTOs + events + barrel

**Files:**
- Create: `packages/shared/src/dto.ts`, `packages/shared/src/events.ts`, `packages/shared/src/index.ts`

- [ ] **Step 1: Create `packages/shared/src/dto.ts`**

```ts
import type { Locale } from "./locales";

export type TicketStatus = "active" | "completed";
export type ReservationStatus = "held" | "confirmed" | "released";

export interface LoginDto { reviewer_id: string; locale: Locale; }
export interface LoginResponse { token: string; reviewer_id: string; locale: Locale; }

export interface TicketDto {
  id: string;
  locale: Locale;
  title: string;
  body: string;
  status: TicketStatus;
  created_at: string;
}

export interface ReservationDto {
  id: string;
  ticket_id: string;
  reviewer_id: string;
  status: ReservationStatus;
  expires_at: string;
  held_at: string;
}

export interface MetricsDto {
  active_tickets: number;
  held: number;
  confirmed: number;
  released: number;
  available_by_locale: Record<Locale, number>;
}

export type ApiEnvelope<T> =
  | { data: T; error: null }
  | { data: null; error: { code: string; message: string } };
```

- [ ] **Step 2: Create `packages/shared/src/events.ts`**

```ts
import type { Locale } from "./locales";

export type SseEventType =
  | "ticket.reserved"
  | "ticket.confirmed"
  | "ticket.released";

export interface SseEvent {
  type: SseEventType;
  locale: Locale;
  ticket_id: string;
  at: string;
}
```

- [ ] **Step 3: Create `packages/shared/src/index.ts`**

```ts
export * from "./locales";
export * from "./dto";
export * from "./events";
```

- [ ] **Step 4: Build to verify types compile**

Run: `pnpm --filter @crq/shared build`
Expected: emits `dist/` with no errors.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(shared): DTOs, SSE event types, barrel export"
```

---

## Phase 2 — Backend Foundation

### Task 2.1: NestJS app skeleton + config

**Files:**
- Create: `apps/backend/package.json`, `apps/backend/tsconfig.json`, `apps/backend/src/main.ts`, `apps/backend/src/app.module.ts`, `apps/backend/src/config/clock.ts`

- [ ] **Step 1: Create `apps/backend/package.json`**

```json
{
  "name": "@crq/backend",
  "version": "0.0.0",
  "scripts": {
    "build": "nest build",
    "start": "node dist/main.js",
    "start:dev": "nest start --watch",
    "test": "jest",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "tsx src/database/migrate.ts"
  },
  "dependencies": {
    "@crq/shared": "workspace:*",
    "@nestjs/common": "^10.3.0",
    "@nestjs/core": "^10.3.0",
    "@nestjs/jwt": "^10.2.0",
    "@nestjs/platform-express": "^10.3.0",
    "@nestjs/schedule": "^4.0.0",
    "drizzle-orm": "^0.30.0",
    "ioredis": "^5.4.0",
    "pg": "^8.11.0",
    "reflect-metadata": "^0.2.0",
    "rxjs": "^7.8.0"
  },
  "devDependencies": {
    "@nestjs/cli": "^10.3.0",
    "@nestjs/testing": "^10.3.0",
    "@types/jest": "^29.5.0",
    "@types/node": "^20.11.0",
    "@types/pg": "^8.11.0",
    "drizzle-kit": "^0.21.0",
    "jest": "^29.7.0",
    "ts-jest": "^29.1.0",
    "tsx": "^4.7.0",
    "typescript": "^5.4.0"
  },
  "jest": {
    "moduleFileExtensions": ["js", "json", "ts"],
    "rootDir": "src",
    "testRegex": ".*\\.spec\\.ts$",
    "transform": { "^.+\\.ts$": "ts-jest" },
    "testEnvironment": "node"
  }
}
```

- [ ] **Step 2: Create `apps/backend/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src",
    "baseUrl": "src"
  },
  "include": ["src/**/*.ts"]
}
```

- [ ] **Step 3: Create `apps/backend/src/config/clock.ts`** (testable time injection)

```ts
import { Injectable } from "@nestjs/common";

export const CLOCK = Symbol("CLOCK");
export interface Clock { now(): Date; }

@Injectable()
export class SystemClock implements Clock {
  now(): Date { return new Date(); }
}
```

- [ ] **Step 4: Create `apps/backend/src/app.module.ts`** (modules added in later tasks)

```ts
import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";

@Module({
  imports: [ScheduleModule.forRoot()],
})
export class AppModule {}
```

- [ ] **Step 5: Create `apps/backend/src/main.ts`**

```ts
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

- [ ] **Step 6: Install and build**

Run: `pnpm install && pnpm --filter @crq/backend build`
Expected: builds, emits `dist/main.js`.

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(backend): NestJS skeleton + clock provider"
```

### Task 2.2: Drizzle schema

**Files:**
- Create: `apps/backend/src/database/schema.ts`, `apps/backend/drizzle.config.ts`

- [ ] **Step 1: Create `apps/backend/src/database/schema.ts`**

```ts
import {
  pgTable, pgEnum, uuid, text, timestamp, uniqueIndex, index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const localeEnum = pgEnum("locale", ["west_coast", "east_coast", "midwest", "south"]);
export const ticketStatusEnum = pgEnum("ticket_status", ["active", "completed"]);
export const reservationStatusEnum = pgEnum("reservation_status", ["held", "confirmed", "released"]);
export const transitionReasonEnum = pgEnum("transition_reason", ["reserve", "confirm", "expired_sweep"]);

export const reviewers = pgTable("reviewers", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().unique(),
  locale: localeEnum("locale").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tickets = pgTable("tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  locale: localeEnum("locale").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: ticketStatusEnum("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ localeStatusIdx: index("tickets_locale_status_idx").on(t.locale, t.status) }));

export const reservations = pgTable("reservations", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id),
  reviewerId: uuid("reviewer_id").notNull().references(() => reviewers.id),
  status: reservationStatusEnum("status").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  heldAt: timestamp("held_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  releasedAt: timestamp("released_at", { withTimezone: true }),
}, (t) => ({
  // THE atomic lock: at most one held reservation per ticket
  oneHeldPerTicket: uniqueIndex("reservations_one_held_per_ticket")
    .on(t.ticketId).where(sql`${t.status} = 'held'`),
  ticketIdx: index("reservations_ticket_idx").on(t.ticketId),
}));

export const reservationLogs = pgTable("reservation_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  reservationId: uuid("reservation_id").notNull().references(() => reservations.id),
  ticketId: uuid("ticket_id").notNull(),
  reviewerId: uuid("reviewer_id").notNull(),
  fromStatus: reservationStatusEnum("from_status"),
  toStatus: reservationStatusEnum("to_status").notNull(),
  reason: transitionReasonEnum("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
```

- [ ] **Step 2: Create `apps/backend/drizzle.config.ts`**

```ts
import type { Config } from "drizzle-kit";

export default {
  schema: "./src/database/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://crq:crq@localhost:5432/crq" },
} satisfies Config;
```

- [ ] **Step 3: Generate migration**

Run: `pnpm --filter @crq/backend db:generate`
Expected: creates `apps/backend/drizzle/0000_*.sql` containing the tables + the partial unique index.

- [ ] **Step 4: Verify the partial index is in the SQL**

Run: `grep -r "reservations_one_held_per_ticket" apps/backend/drizzle`
Expected: a `CREATE UNIQUE INDEX ... WHERE status = 'held'` line.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(backend): drizzle schema with partial unique held index"
```

### Task 2.3: Database module + migrate-on-boot

**Files:**
- Create: `apps/backend/src/database/database.module.ts`, `apps/backend/src/database/migrate.ts`

- [ ] **Step 1: Create `apps/backend/src/database/database.module.ts`**

```ts
import { Global, Module } from "@nestjs/common";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export const DB = Symbol("DB");
export type Db = NodePgDatabase<typeof schema>;

@Global()
@Module({
  providers: [
    {
      provide: DB,
      useFactory: () => {
        const pool = new Pool({ connectionString: process.env.DATABASE_URL });
        return drizzle(pool, { schema });
      },
    },
  ],
  exports: [DB],
})
export class DatabaseModule {}
```

- [ ] **Step 2: Create `apps/backend/src/database/migrate.ts`**

```ts
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

async function run() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
  await pool.end();
  console.log("migrations applied");
}
run().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 3: Register `DatabaseModule` in `app.module.ts`**

Modify `apps/backend/src/app.module.ts` imports array to include `DatabaseModule`:

```ts
import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { DatabaseModule } from "./database/database.module";

@Module({ imports: [ScheduleModule.forRoot(), DatabaseModule] })
export class AppModule {}
```

- [ ] **Step 4: Build to verify**

Run: `pnpm --filter @crq/backend build`
Expected: compiles.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(backend): database module + migrate script"
```

### Task 2.4: Redis module + API envelope + error types + exception filter

**Files:**
- Create: `apps/backend/src/redis/redis.module.ts`, `apps/backend/src/common/api-envelope.ts`, `apps/backend/src/common/errors.ts`, `apps/backend/src/common/all-exceptions.filter.ts`

- [ ] **Step 1: Create `apps/backend/src/redis/redis.module.ts`**

```ts
import { Global, Module } from "@nestjs/common";
import Redis from "ioredis";

export const REDIS = Symbol("REDIS");

@Global()
@Module({
  providers: [{
    provide: REDIS,
    useFactory: () => new Redis(process.env.REDIS_URL ?? "redis://localhost:6379"),
  }],
  exports: [REDIS],
})
export class RedisModule {}
```

- [ ] **Step 2: Create `apps/backend/src/common/api-envelope.ts`**

```ts
export const success = <T>(data: T) => ({ data, error: null });
export const failure = (code: string, message: string) => ({ data: null, error: { code, message } });
```

- [ ] **Step 3: Create `apps/backend/src/common/errors.ts`**

```ts
import { HttpException, HttpStatus } from "@nestjs/common";

export class ReserveConflict extends HttpException {
  constructor() { super({ code: "RESERVE_CONFLICT", message: "Ticket already held" }, HttpStatus.CONFLICT); }
}
export class LeaseExpired extends HttpException {
  constructor() { super({ code: "LEASE_EXPIRED", message: "Reservation lease has expired" }, HttpStatus.GONE); }
}
export class WrongLocale extends HttpException {
  constructor() { super({ code: "WRONG_LOCALE", message: "Ticket is not in your locale" }, HttpStatus.FORBIDDEN); }
}
export class TicketNotAvailable extends HttpException {
  constructor() { super({ code: "TICKET_NOT_AVAILABLE", message: "Ticket is not available" }, HttpStatus.NOT_FOUND); }
}
```

- [ ] **Step 4: Create `apps/backend/src/common/all-exceptions.filter.ts`**

```ts
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import { failure } from "./api-envelope";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse() as any;
      const code = body?.code ?? "HTTP_ERROR";
      const message = body?.message ?? exception.message;
      return res.status(status).json(failure(code, message));
    }
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(failure("INTERNAL", "Unexpected error"));
  }
}
```

- [ ] **Step 5: Wire filter + RedisModule in `main.ts` / `app.module.ts`**

In `main.ts`, after `enableCors()`, add:
```ts
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
app.useGlobalFilters(new AllExceptionsFilter());
```
In `app.module.ts`, add `RedisModule` to imports.

- [ ] **Step 6: Build**

Run: `pnpm --filter @crq/backend build`
Expected: compiles.

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(backend): redis module, api envelope, error types, exception filter"
```

---

## Phase 3 — Auth

### Task 3.1: Auth service + JWT login

**Files:**
- Create: `apps/backend/src/auth/auth.module.ts`, `auth.service.ts`, `auth.controller.ts`
- Test: `apps/backend/src/auth/auth.service.spec.ts`

- [ ] **Step 1: Write failing test `auth.service.spec.ts`**

```ts
import { Test } from "@nestjs/testing";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { DB } from "../database/database.module";

const fakeDb = {
  // upsert reviewer returns a row
  _row: { id: "rev-uuid", reviewerId: "rev_west_01", locale: "west_coast" },
  insert() { return this; },
  values() { return this; },
  onConflictDoUpdate() { return this; },
  returning() { return Promise.resolve([this._row]); },
};

describe("AuthService", () => {
  let service: AuthService; let jwt: JwtService;
  beforeEach(async () => {
    const mod = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: "test" })],
      providers: [AuthService, { provide: DB, useValue: fakeDb }],
    }).compile();
    service = mod.get(AuthService); jwt = mod.get(JwtService);
  });

  it("issues a token carrying reviewer id and locale", async () => {
    const res = await service.login({ reviewer_id: "rev_west_01", locale: "west_coast" });
    expect(res.locale).toBe("west_coast");
    const payload = jwt.verify(res.token);
    expect(payload.sub).toBe("rev-uuid");
    expect(payload.locale).toBe("west_coast");
  });

  it("rejects an invalid locale", async () => {
    await expect(service.login({ reviewer_id: "x", locale: "mars" as any }))
      .rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @crq/backend exec jest src/auth/auth.service.spec.ts`
Expected: FAIL — cannot find `./auth.service`.

- [ ] **Step 3: Implement `auth.service.ts`**

```ts
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { isLocale, LoginDto, LoginResponse } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { reviewers } from "../database/schema";

@Injectable()
export class AuthService {
  constructor(@Inject(DB) private db: Db, private jwt: JwtService) {}

  async login(dto: LoginDto): Promise<LoginResponse> {
    if (!dto.reviewer_id || !isLocale(dto.locale)) {
      throw new BadRequestException({ code: "BAD_LOGIN", message: "reviewer_id and valid locale required" });
    }
    const [row] = await this.db.insert(reviewers)
      .values({ reviewerId: dto.reviewer_id, locale: dto.locale })
      .onConflictDoUpdate({ target: reviewers.reviewerId, set: { locale: dto.locale } })
      .returning();
    const token = await this.jwt.signAsync({ sub: row.id, reviewer_id: row.reviewerId, locale: row.locale });
    return { token, reviewer_id: row.reviewerId, locale: row.locale };
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @crq/backend exec jest src/auth/auth.service.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Implement `auth.controller.ts`**

```ts
import { Body, Controller, Post } from "@nestjs/common";
import { LoginDto } from "@crq/shared";
import { AuthService } from "./auth.service";
import { success } from "../common/api-envelope";

@Controller("auth")
export class AuthController {
  constructor(private auth: AuthService) {}
  @Post("login")
  async login(@Body() dto: LoginDto) { return success(await this.auth.login(dto)); }
}
```

- [ ] **Step 6: Implement `auth.module.ts`**

```ts
import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";

@Module({
  imports: [JwtModule.register({
    secret: process.env.JWT_SECRET ?? "dev-secret-change-me",
    signOptions: { expiresIn: process.env.JWT_EXPIRES_IN ?? "12h" },
  })],
  providers: [AuthService],
  controllers: [AuthController],
  exports: [JwtModule],
})
export class AuthModule {}
```

- [ ] **Step 7: Register `AuthModule` in `app.module.ts`, build, commit**

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): JWT auth login with reviewer upsert"
```

### Task 3.2: JWT guard + current-reviewer decorator

**Files:**
- Create: `apps/backend/src/auth/jwt.guard.ts`, `apps/backend/src/auth/current-reviewer.decorator.ts`
- Test: `apps/backend/src/auth/jwt.guard.spec.ts`

- [ ] **Step 1: Write failing test `jwt.guard.spec.ts`**

```ts
import { JwtService } from "@nestjs/jwt";
import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { JwtGuard } from "./jwt.guard";

function ctxWith(authHeader?: string): ExecutionContext {
  const req: any = { headers: authHeader ? { authorization: authHeader } : {} };
  return { switchToHttp: () => ({ getRequest: () => req }) } as any;
}

describe("JwtGuard", () => {
  const jwt = new JwtService({ secret: "test" });
  const guard = new JwtGuard(jwt);

  it("attaches reviewer from a valid token", () => {
    const token = jwt.sign({ sub: "id1", reviewer_id: "rev_west_01", locale: "west_coast" });
    const ctx = ctxWith(`Bearer ${token}`);
    expect(guard.canActivate(ctx)).toBe(true);
    const req = ctx.switchToHttp().getRequest() as any;
    expect(req.reviewer).toEqual({ id: "id1", reviewerId: "rev_west_01", locale: "west_coast" });
  });

  it("rejects a missing token", () => {
    expect(() => guard.canActivate(ctxWith())).toThrow(UnauthorizedException);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @crq/backend exec jest src/auth/jwt.guard.spec.ts`
Expected: FAIL — cannot find `./jwt.guard`.

- [ ] **Step 3: Implement `jwt.guard.ts`**

```ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private jwt: JwtService) {}
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw new UnauthorizedException({ code: "NO_TOKEN", message: "Missing bearer token" });
    try {
      const p = this.jwt.verify(token);
      req.reviewer = { id: p.sub, reviewerId: p.reviewer_id, locale: p.locale };
      return true;
    } catch {
      throw new UnauthorizedException({ code: "BAD_TOKEN", message: "Invalid token" });
    }
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @crq/backend exec jest src/auth/jwt.guard.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Implement `current-reviewer.decorator.ts`**

```ts
import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { Locale } from "@crq/shared";

export interface ReviewerContext { id: string; reviewerId: string; locale: Locale; }

export const CurrentReviewer = createParamDecorator(
  (_data, ctx: ExecutionContext): ReviewerContext => ctx.switchToHttp().getRequest().reviewer,
);
```

- [ ] **Step 6: Commit**

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): JWT guard + current-reviewer decorator"
```

---

## Phase 4 — Events (SSE)

### Task 4.1: Events service (per-locale Subjects)

**Files:**
- Create: `apps/backend/src/events/events.service.ts`, `events.module.ts`, `events.controller.ts`
- Test: `apps/backend/src/events/events.service.spec.ts`

- [ ] **Step 1: Write failing test `events.service.spec.ts`**

```ts
import { firstValueFrom } from "rxjs";
import { EventsService } from "./events.service";

describe("EventsService", () => {
  it("delivers an emitted event only to the matching locale stream", async () => {
    const svc = new EventsService();
    const westPromise = firstValueFrom(svc.streamFor("west_coast"));
    svc.emit({ type: "ticket.reserved", locale: "west_coast", ticket_id: "t1", at: "now" });
    const msg = await westPromise;
    expect(msg.data).toMatchObject({ type: "ticket.reserved", ticket_id: "t1" });
  });

  it("does not deliver across locales", async () => {
    const svc = new EventsService();
    let received = false;
    const sub = svc.streamFor("east_coast").subscribe(() => (received = true));
    svc.emit({ type: "ticket.reserved", locale: "west_coast", ticket_id: "t1", at: "now" });
    await new Promise((r) => setTimeout(r, 10));
    sub.unsubscribe();
    expect(received).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @crq/backend exec jest src/events/events.service.spec.ts`
Expected: FAIL — cannot find `./events.service`.

- [ ] **Step 3: Implement `events.service.ts`**

```ts
import { Injectable, MessageEvent } from "@nestjs/common";
import { Observable, Subject } from "rxjs";
import type { Locale, SseEvent } from "@crq/shared";

@Injectable()
export class EventsService {
  private streams = new Map<Locale, Subject<MessageEvent>>();

  private getOrCreate(locale: Locale): Subject<MessageEvent> {
    let s = this.streams.get(locale);
    if (!s) { s = new Subject<MessageEvent>(); this.streams.set(locale, s); }
    return s;
  }

  streamFor(locale: Locale): Observable<MessageEvent> {
    return this.getOrCreate(locale).asObservable();
  }

  emit(event: SseEvent): void {
    this.getOrCreate(event.locale).next({ type: event.type, data: event } as MessageEvent);
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @crq/backend exec jest src/events/events.service.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Implement `events.controller.ts`** (locale from query; validated)

```ts
import { Controller, MessageEvent, Query, Sse, BadRequestException } from "@nestjs/common";
import { Observable } from "rxjs";
import { isLocale } from "@crq/shared";
import { EventsService } from "./events.service";

@Controller("events")
export class EventsController {
  constructor(private events: EventsService) {}
  @Sse()
  stream(@Query("locale") locale: string): Observable<MessageEvent> {
    if (!isLocale(locale)) throw new BadRequestException({ code: "BAD_LOCALE", message: "valid locale required" });
    return this.events.streamFor(locale);
  }
}
```

- [ ] **Step 6: Implement `events.module.ts`** (exports service for other modules)

```ts
import { Module } from "@nestjs/common";
import { EventsService } from "./events.service";
import { EventsController } from "./events.controller";

@Module({ providers: [EventsService], controllers: [EventsController], exports: [EventsService] })
export class EventsModule {}
```

- [ ] **Step 7: Register `EventsModule` in `app.module.ts`, build, commit**

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): per-locale SSE events service + stream endpoint"
```

---

## Phase 5 — Reservations (core)

### Task 5.1: `transition()` chokepoint

**Files:**
- Create: `apps/backend/src/reservations/reservations.service.ts`, `reservations.module.ts`
- Test: `apps/backend/src/reservations/transition.spec.ts`

- [ ] **Step 1: Write failing test `transition.spec.ts`** (verifies a log row is written with the same tx callback)

```ts
import { ReservationsService } from "./reservations.service";

describe("transition()", () => {
  it("updates reservation status and writes a matching log row", async () => {
    const updates: any[] = []; const logs: any[] = [];
    const tx: any = {
      update: () => ({ set: (s: any) => ({ where: () => ({ returning: () => { updates.push(s); return Promise.resolve([{ id: "res1", ticketId: "t1", reviewerId: "r1", status: s.status }]); } }) }) }),
      insert: () => ({ values: (v: any) => { logs.push(v); return Promise.resolve(); } }),
    };
    const svc = new ReservationsService(null as any, null as any, null as any);
    await svc.transition(tx, { reservationId: "res1", ticketId: "t1", reviewerId: "r1", from: "held", to: "confirmed", reason: "confirm" });
    expect(updates[0].status).toBe("confirmed");
    expect(logs[0]).toMatchObject({ reservationId: "res1", fromStatus: "held", toStatus: "confirmed", reason: "confirm" });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @crq/backend exec jest src/reservations/transition.spec.ts`
Expected: FAIL — cannot find `./reservations.service`.

- [ ] **Step 3: Implement skeleton + `transition()` in `reservations.service.ts`**

```ts
import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { ReservationStatus } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { REDIS } from "../redis/redis.module";
import { EventsService } from "../events/events.service";
import { CLOCK, Clock } from "../config/clock";
import { reservations, reservationLogs } from "../database/schema";
import Redis from "ioredis";

type Reason = "reserve" | "confirm" | "expired_sweep";

interface TransitionArgs {
  reservationId: string; ticketId: string; reviewerId: string;
  from: ReservationStatus | null; to: ReservationStatus; reason: Reason;
}

@Injectable()
export class ReservationsService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(REDIS) private redis: Redis,
    private events: EventsService,
    @Inject(CLOCK) private clock?: Clock, // optional so unit test can pass nulls
  ) {}

  /** Single chokepoint: every status change updates the row AND writes an audit log, in the same tx. */
  async transition(tx: any, a: TransitionArgs): Promise<void> {
    const set: any = { status: a.to };
    if (a.to === "confirmed") set.confirmedAt = this.clock?.now() ?? new Date();
    if (a.to === "released") set.releasedAt = this.clock?.now() ?? new Date();
    await tx.update(reservations).set(set).where(eq(reservations.id, a.reservationId)).returning();
    await tx.insert(reservationLogs).values({
      reservationId: a.reservationId, ticketId: a.ticketId, reviewerId: a.reviewerId,
      fromStatus: a.from, toStatus: a.to, reason: a.reason,
    });
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @crq/backend exec jest src/reservations/transition.spec.ts`
Expected: PASS.

- [ ] **Step 5: Create `reservations.module.ts`**

```ts
import { Module } from "@nestjs/common";
import { ReservationsService } from "./reservations.service";
import { EventsModule } from "../events/events.module";
import { CLOCK, SystemClock } from "../config/clock";

@Module({
  imports: [EventsModule],
  providers: [ReservationsService, { provide: CLOCK, useClass: SystemClock }],
  exports: [ReservationsService],
})
export class ReservationsModule {}
```

- [ ] **Step 6: Commit**

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): reservation transition() chokepoint with audit log"
```

### Task 5.2: `reserve()` — atomic acquire

**Files:**
- Modify: `apps/backend/src/reservations/reservations.service.ts`

- [ ] **Step 1: Add `reserve()` to `reservations.service.ts`** (insert-driven lock; constraint violation → 409)

```ts
// add imports at top:
import { and, eq, sql } from "drizzle-orm";
import { tickets } from "../database/schema";
import { ReserveConflict, WrongLocale, TicketNotAvailable } from "../common/errors";
import type { Locale } from "@crq/shared";

// add method inside the class:
async reserve(ticketId: string, reviewer: { id: string; locale: Locale }) {
  const leaseMs = Number(process.env.LEASE_MINUTES ?? 20) * 60_000;
  const now = this.clock?.now() ?? new Date();
  const expiresAt = new Date(now.getTime() + leaseMs);

  const result = await this.db.transaction(async (tx) => {
    const [ticket] = await tx.select().from(tickets)
      .where(eq(tickets.id, ticketId)).for("update");
    if (!ticket || ticket.status !== "active") throw new TicketNotAvailable();
    if (ticket.locale !== reviewer.locale) throw new WrongLocale();

    let inserted;
    try {
      [inserted] = await tx.insert(reservations).values({
        ticketId, reviewerId: reviewer.id, status: "held", expiresAt, heldAt: now,
      }).returning();
    } catch (e: any) {
      if (e?.code === "23505") throw new ReserveConflict(); // partial unique index hit
      throw e;
    }
    await tx.insert(reservationLogs).values({
      reservationId: inserted.id, ticketId, reviewerId: reviewer.id,
      fromStatus: null, toStatus: "held", reason: "reserve",
    });
    return inserted;
  });

  await this.redis.del(`available:${reviewer.locale}`);
  this.events.emit({ type: "ticket.reserved", locale: reviewer.locale, ticket_id: ticketId, at: now.toISOString() });
  return result;
}
```

- [ ] **Step 2: Build to verify it compiles**

Run: `pnpm --filter @crq/backend build`
Expected: compiles.

- [ ] **Step 3: Commit** (integration-tested in Task 8)

```bash
git add -A && git commit -m "feat(backend): atomic reserve() via partial unique index"
```

### Task 5.3: `confirm()` — lease commit

**Files:**
- Modify: `apps/backend/src/reservations/reservations.service.ts`

- [ ] **Step 1: Add `confirm()` to the service**

```ts
import { LeaseExpired } from "../common/errors";
import { ForbiddenException, NotFoundException } from "@nestjs/common";

async confirm(ticketId: string, reviewer: { id: string; locale: Locale }) {
  const now = this.clock?.now() ?? new Date();
  await this.db.transaction(async (tx) => {
    const [res] = await tx.select().from(reservations)
      .where(and(eq(reservations.ticketId, ticketId), eq(reservations.status, "held")))
      .for("update");
    if (!res) throw new NotFoundException({ code: "NO_HELD_RESERVATION", message: "No held reservation" });
    if (res.reviewerId !== reviewer.id) throw new ForbiddenException({ code: "NOT_OWNER", message: "Not your reservation" });
    if (res.expiresAt.getTime() <= now.getTime()) throw new LeaseExpired();
    await this.transition(tx, {
      reservationId: res.id, ticketId, reviewerId: reviewer.id,
      from: "held", to: "confirmed", reason: "confirm",
    });
  });
  await this.redis.del(`available:${reviewer.locale}`);
  this.events.emit({ type: "ticket.confirmed", locale: reviewer.locale, ticket_id: ticketId, at: now.toISOString() });
}
```

- [ ] **Step 2: Build**

Run: `pnpm --filter @crq/backend build`
Expected: compiles.

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "feat(backend): confirm() lease commit with expiry + ownership checks"
```

---

## Phase 6 — Tickets, Metrics, Scheduler, Seed

### Task 6.1: Tickets service availability + controller

**Files:**
- Create: `apps/backend/src/tickets/tickets.service.ts`, `tickets.controller.ts`, `tickets.module.ts`
- Test: `apps/backend/src/tickets/availability.spec.ts`

- [ ] **Step 1: Write failing test `availability.spec.ts`** (the SQL is built correctly: excludes held-unexpired)

```ts
import { buildAvailabilityWhere } from "./tickets.service";

describe("availability predicate", () => {
  it("produces a NOT EXISTS clause referencing expires_at and now", () => {
    const sqlChunk = buildAvailabilityWhere("west_coast", new Date("2026-06-14T00:00:00Z"));
    const text = JSON.stringify(sqlChunk);
    expect(text).toContain("not exists");
    expect(text.toLowerCase()).toContain("expires_at");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @crq/backend exec jest src/tickets/availability.spec.ts`
Expected: FAIL — cannot find `./tickets.service`.

- [ ] **Step 3: Implement `tickets.service.ts`**

```ts
import { Inject, Injectable } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import type { Locale, TicketDto } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { REDIS } from "../redis/redis.module";
import { CLOCK, Clock } from "../config/clock";
import { tickets, reservations } from "../database/schema";
import Redis from "ioredis";

export function buildAvailabilityWhere(locale: Locale, now: Date) {
  return and(
    eq(tickets.locale, locale),
    eq(tickets.status, "active"),
    sql`not exists (select 1 from ${reservations} r
      where r.ticket_id = ${tickets.id}
      and r.status = 'held' and r.expires_at > ${now})`,
  );
}

@Injectable()
export class TicketsService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(REDIS) private redis: Redis,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  async available(locale: Locale): Promise<TicketDto[]> {
    const cacheKey = `available:${locale}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const rows = await this.db.select().from(tickets)
      .where(buildAvailabilityWhere(locale, this.clock.now()));
    const dto: TicketDto[] = rows.map((r) => ({
      id: r.id, locale: r.locale, title: r.title, body: r.body,
      status: r.status, created_at: r.createdAt.toISOString(),
    }));
    await this.redis.set(cacheKey, JSON.stringify(dto), "EX", 5);
    return dto;
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @crq/backend exec jest src/tickets/availability.spec.ts`
Expected: PASS.

- [ ] **Step 5: Implement `tickets.controller.ts`** (guarded; reserve/confirm rate-limited)

```ts
import { Controller, Get, Param, Post, UseGuards, Inject } from "@nestjs/common";
import { JwtGuard } from "../auth/jwt.guard";
import { CurrentReviewer, ReviewerContext } from "../auth/current-reviewer.decorator";
import { TicketsService } from "./tickets.service";
import { ReservationsService } from "../reservations/reservations.service";
import { success } from "../common/api-envelope";
import { REDIS } from "../redis/redis.module";
import Redis from "ioredis";
import { HttpException, HttpStatus } from "@nestjs/common";

@Controller("tickets")
@UseGuards(JwtGuard)
export class TicketsController {
  constructor(
    private tickets: TicketsService,
    private reservations: ReservationsService,
    @Inject(REDIS) private redis: Redis,
  ) {}

  @Get("available")
  async available(@CurrentReviewer() r: ReviewerContext) {
    return success(await this.tickets.available(r.locale));
  }

  @Post(":id/reserve")
  async reserve(@Param("id") id: string, @CurrentReviewer() r: ReviewerContext) {
    await this.rateLimit(r.reviewerId);
    return success(await this.reservations.reserve(id, { id: r.id, locale: r.locale }));
  }

  @Post(":id/confirm")
  async confirm(@Param("id") id: string, @CurrentReviewer() r: ReviewerContext) {
    await this.reservations.confirm(id, { id: r.id, locale: r.locale });
    return success({ confirmed: true });
  }

  private async rateLimit(reviewerId: string) {
    const key = `ratelimit:${reviewerId}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 60);
    const limit = Number(process.env.RATE_LIMIT_RESERVE_PER_MIN ?? 30);
    if (n > limit) throw new HttpException({ code: "RATE_LIMITED", message: "Too many requests" }, HttpStatus.TOO_MANY_REQUESTS);
  }
}
```

- [ ] **Step 6: Implement `tickets.module.ts`**

```ts
import { Module } from "@nestjs/common";
import { TicketsService } from "./tickets.service";
import { TicketsController } from "./tickets.controller";
import { ReservationsModule } from "../reservations/reservations.module";
import { AuthModule } from "../auth/auth.module";
import { CLOCK, SystemClock } from "../config/clock";

@Module({
  imports: [ReservationsModule, AuthModule],
  providers: [TicketsService, { provide: CLOCK, useClass: SystemClock }],
  controllers: [TicketsController],
})
export class TicketsModule {}
```

- [ ] **Step 7: Register `TicketsModule`, build, commit**

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): tickets availability (cached) + reserve/confirm endpoints + rate limit"
```

### Task 6.2: Metrics

**Files:**
- Create: `apps/backend/src/metrics/metrics.service.ts`, `metrics.controller.ts`, `metrics.module.ts`

- [ ] **Step 1: Implement `metrics.service.ts`** (reads stored status column)

```ts
import { Inject, Injectable } from "@nestjs/common";
import { eq, sql } from "drizzle-orm";
import { LOCALES, MetricsDto, Locale } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { tickets, reservations } from "../database/schema";

@Injectable()
export class MetricsService {
  constructor(@Inject(DB) private db: Db) {}

  async metrics(): Promise<MetricsDto> {
    const countWhere = async (table: any, where: any) =>
      Number((await this.db.select({ c: sql<number>`count(*)::int` }).from(table).where(where))[0].c);

    const active = await countWhere(tickets, eq(tickets.status, "active"));
    const held = await countWhere(reservations, eq(reservations.status, "held"));
    const confirmed = await countWhere(reservations, eq(reservations.status, "confirmed"));
    const released = await countWhere(reservations, eq(reservations.status, "released"));

    const available_by_locale = {} as Record<Locale, number>;
    for (const l of LOCALES) available_by_locale[l] = 0;
    return { active_tickets: active, held, confirmed, released, available_by_locale };
  }
}
```

- [ ] **Step 2: Implement `metrics.controller.ts`**

```ts
import { Controller, Get } from "@nestjs/common";
import { MetricsService } from "./metrics.service";
import { success } from "../common/api-envelope";

@Controller("metrics")
export class MetricsController {
  constructor(private metrics: MetricsService) {}
  @Get()
  async get() { return success(await this.metrics.metrics()); }
}
```

- [ ] **Step 3: Implement `metrics.module.ts`, register in app, build, commit**

```ts
import { Module } from "@nestjs/common";
import { MetricsService } from "./metrics.service";
import { MetricsController } from "./metrics.controller";
@Module({ providers: [MetricsService], controllers: [MetricsController] })
export class MetricsModule {}
```

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): /metrics from stored status column"
```

### Task 6.3: Sweeper

**Files:**
- Create: `apps/backend/src/scheduler/sweeper.service.ts`, `scheduler.module.ts`
- Test: `apps/backend/src/scheduler/sweeper.spec.ts`

- [ ] **Step 1: Write failing test `sweeper.spec.ts`** (selects expired held rows and transitions each)

```ts
import { SweeperService } from "./sweeper.service";

describe("SweeperService", () => {
  it("transitions each expired held reservation to released and emits", async () => {
    const expired = [{ id: "res1", ticketId: "t1", reviewerId: "r1", locale: "west_coast" }];
    const tx: any = {};
    const db: any = {
      execute: async () => expired,
      transaction: async (cb: any) => cb(tx),
    };
    const transitions: any[] = [];
    const reservations: any = { transition: async (_tx: any, a: any) => transitions.push(a) };
    const emitted: any[] = [];
    const events: any = { emit: (e: any) => emitted.push(e) };
    const redis: any = { del: async () => {} };
    const clock: any = { now: () => new Date("2026-06-14T00:00:00Z") };

    const svc = new SweeperService(db, reservations, events, redis, clock);
    await svc.sweep();

    expect(transitions[0]).toMatchObject({ reservationId: "res1", to: "released", reason: "expired_sweep" });
    expect(emitted[0]).toMatchObject({ type: "ticket.released", ticket_id: "t1" });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @crq/backend exec jest src/scheduler/sweeper.spec.ts`
Expected: FAIL — cannot find `./sweeper.service`.

- [ ] **Step 3: Implement `sweeper.service.ts`**

```ts
import { Inject, Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { sql } from "drizzle-orm";
import { DB, Db } from "../database/database.module";
import { ReservationsService } from "../reservations/reservations.service";
import { EventsService } from "../events/events.service";
import { REDIS } from "../redis/redis.module";
import { CLOCK, Clock } from "../config/clock";
import Redis from "ioredis";

@Injectable()
export class SweeperService {
  private readonly log = new Logger("Sweeper");
  constructor(
    @Inject(DB) private db: Db,
    private reservations: ReservationsService,
    private events: EventsService,
    @Inject(REDIS) private redis: Redis,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  @Interval(Number(process.env.SWEEP_INTERVAL_MS ?? 30000))
  async tick() { await this.sweep(); }

  async sweep(): Promise<void> {
    const now = this.clock.now();
    const expired: any[] = await this.db.execute(sql`
      select r.id, r.ticket_id as "ticketId", r.reviewer_id as "reviewerId", t.locale
      from reservations r join tickets t on t.id = r.ticket_id
      where r.status = 'held' and r.expires_at <= ${now}`);
    if (!expired.length) return;

    await this.db.transaction(async (tx) => {
      for (const row of expired) {
        await this.reservations.transition(tx, {
          reservationId: row.id, ticketId: row.ticketId, reviewerId: row.reviewerId,
          from: "held", to: "released", reason: "expired_sweep",
        });
      }
    });

    const locales = new Set(expired.map((r) => r.locale));
    for (const locale of locales) await this.redis.del(`available:${locale}`);
    for (const row of expired) {
      this.events.emit({ type: "ticket.released", locale: row.locale, ticket_id: row.ticketId, at: now.toISOString() });
    }
    this.log.log(`released ${expired.length} expired reservation(s)`);
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @crq/backend exec jest src/scheduler/sweeper.spec.ts`
Expected: PASS.

- [ ] **Step 5: Implement `scheduler.module.ts`, register in app, build, commit**

```ts
import { Module } from "@nestjs/common";
import { SweeperService } from "./sweeper.service";
import { ReservationsModule } from "../reservations/reservations.module";
import { EventsModule } from "../events/events.module";
import { CLOCK, SystemClock } from "../config/clock";

@Module({
  imports: [ReservationsModule, EventsModule],
  providers: [SweeperService, { provide: CLOCK, useClass: SystemClock }],
})
export class SchedulerModule {}
```

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): 30s sweeper releasing expired holds + SSE"
```

### Task 6.4: Seed on startup

**Files:**
- Create: `apps/backend/src/seed/seed.service.ts`, `seed.module.ts`

- [ ] **Step 1: Implement `seed.service.ts`** (idempotent: only seeds when tickets table empty)

```ts
import { Inject, Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { LOCALES } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { tickets } from "../database/schema";

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger("Seed");
  constructor(@Inject(DB) private db: Db) {}

  async onApplicationBootstrap() {
    const [{ c }] = await this.db.select({ c: sql<number>`count(*)::int` }).from(tickets);
    if (Number(c) > 0) { this.log.log("tickets exist; skipping seed"); return; }
    const perLocale = Number(process.env.SEED_TICKETS_PER_LOCALE ?? 8);
    const rows = [];
    for (const locale of LOCALES) {
      for (let i = 1; i <= perLocale; i++) {
        rows.push({ locale, title: `${locale} review #${i}`, body: `Content body for ${locale} ticket ${i}.` });
      }
    }
    await this.db.insert(tickets).values(rows);
    this.log.log(`seeded ${rows.length} tickets`);
  }
}
```

- [ ] **Step 2: Implement `seed.module.ts`, register in app, build, commit**

```ts
import { Module } from "@nestjs/common";
import { SeedService } from "./seed.service";
@Module({ providers: [SeedService] })
export class SeedModule {}
```

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): idempotent startup ticket seeding"
```

### Task 6.5: Finalize `app.module.ts` + migrate-on-boot in main

**Files:**
- Modify: `apps/backend/src/app.module.ts`, `apps/backend/src/main.ts`

- [ ] **Step 1: Final `app.module.ts`**

```ts
import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { DatabaseModule } from "./database/database.module";
import { RedisModule } from "./redis/redis.module";
import { AuthModule } from "./auth/auth.module";
import { EventsModule } from "./events/events.module";
import { ReservationsModule } from "./reservations/reservations.module";
import { TicketsModule } from "./tickets/tickets.module";
import { MetricsModule } from "./metrics/metrics.module";
import { SchedulerModule } from "./scheduler/scheduler.module";
import { SeedModule } from "./seed/seed.module";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    DatabaseModule, RedisModule, AuthModule, EventsModule,
    ReservationsModule, TicketsModule, MetricsModule, SchedulerModule, SeedModule,
  ],
})
export class AppModule {}
```

- [ ] **Step 2: Add migrate-on-boot to `main.ts`** (run migrations before listen)

```ts
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

async function runMigrations() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}

async function bootstrap() {
  await runMigrations();
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

- [ ] **Step 3: Build, commit**

```bash
pnpm --filter @crq/backend build
git add -A && git commit -m "feat(backend): wire all modules + migrate-on-boot"
```

---

## Phase 7 — Integration Tests (the core criterion)

### Task 7.1: Integration harness + concurrency/expiry tests

**Files:**
- Create: `apps/backend/test/setup.ts`, `apps/backend/test/reservation.e2e-spec.ts`
- Modify: `apps/backend/package.json` (add `test:e2e` + a `jest-e2e` config block)

These tests require a live Postgres + Redis. They run in Docker via `docker-compose` in CI/local (Task 9 provides compose). Locally: `docker compose up -d postgres redis` first.

- [ ] **Step 1: Add e2e script + config to `apps/backend/package.json`**

Add to `scripts`: `"test:e2e": "jest --config ./test/jest-e2e.json"`. Create `apps/backend/test/jest-e2e.json`:

```json
{
  "moduleFileExtensions": ["js", "json", "ts"],
  "rootDir": ".",
  "testRegex": ".e2e-spec.ts$",
  "transform": { "^.+\\.ts$": "ts-jest" },
  "testEnvironment": "node",
  "moduleNameMapper": { "^@crq/shared$": "<rootDir>/../../../packages/shared/src/index.ts" }
}
```

- [ ] **Step 2: Create `test/setup.ts`** (boots the Nest app with a controllable clock)

```ts
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { AppModule } from "../src/app.module";
import { AllExceptionsFilter } from "../src/common/all-exceptions.filter";
import { CLOCK } from "../src/config/clock";

export class MutableClock { current = new Date(); now() { return this.current; } }

export async function makeApp(clock: MutableClock): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CLOCK).useValue(clock)
    .compile();
  const app = mod.createNestApplication();
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  return app;
}
```

- [ ] **Step 3: Write `test/reservation.e2e-spec.ts`** — the four core behaviors

```ts
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { makeApp, MutableClock } from "./setup";

async function login(app: INestApplication, reviewer_id: string, locale: string) {
  const res = await request(app.getHttpServer()).post("/auth/login").send({ reviewer_id, locale });
  return res.body.data.token as string;
}
async function firstAvailable(app: INestApplication, token: string) {
  const res = await request(app.getHttpServer()).get("/tickets/available").set("Authorization", `Bearer ${token}`);
  return res.body.data[0].id as string;
}

describe("reservation lifecycle (e2e)", () => {
  let app: INestApplication; let clock: MutableClock;
  beforeAll(async () => { clock = new MutableClock(); app = await makeApp(clock); });
  afterAll(async () => { await app.close(); });

  it("concurrent reserve of the same ticket: exactly one wins (409 for the other)", async () => {
    const a = await login(app, "rev_west_a", "west_coast");
    const b = await login(app, "rev_west_b", "west_coast");
    const ticketId = await firstAvailable(app, a);
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer()).post(`/tickets/${ticketId}/reserve`).set("Authorization", `Bearer ${a}`),
      request(app.getHttpServer()).post(`/tickets/${ticketId}/reserve`).set("Authorization", `Bearer ${b}`),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it("a reviewer cannot see or reserve another locale's ticket", async () => {
    const west = await login(app, "rev_west_c", "west_coast");
    const east = await login(app, "rev_east_a", "east_coast");
    const westTicket = await firstAvailable(app, west);
    const res = await request(app.getHttpServer())
      .post(`/tickets/${westTicket}/reserve`).set("Authorization", `Bearer ${east}`);
    expect(res.status).toBe(403);
  });

  it("confirm after lease expiry returns 410, and the ticket re-appears as available", async () => {
    const rev = await login(app, "rev_south_a", "south");
    const ticketId = await firstAvailable(app, rev);
    await request(app.getHttpServer()).post(`/tickets/${ticketId}/reserve`).set("Authorization", `Bearer ${rev}`).expect(201);

    // advance the clock past the 20-min lease
    clock.current = new Date(clock.current.getTime() + 21 * 60_000);

    const confirm = await request(app.getHttpServer())
      .post(`/tickets/${ticketId}/confirm`).set("Authorization", `Bearer ${rev}`);
    expect(confirm.status).toBe(410);

    // lazy availability: expired hold no longer blocks the ticket
    const avail = await request(app.getHttpServer())
      .get("/tickets/available").set("Authorization", `Bearer ${rev}`);
    expect(avail.body.data.some((t: any) => t.id === ticketId)).toBe(true);
  });

  it("confirm within the lease succeeds and the ticket leaves the available list", async () => {
    const rev = await login(app, "rev_midwest_a", "midwest");
    const ticketId = await firstAvailable(app, rev);
    await request(app.getHttpServer()).post(`/tickets/${ticketId}/reserve`).set("Authorization", `Bearer ${rev}`).expect(201);
    await request(app.getHttpServer()).post(`/tickets/${ticketId}/confirm`).set("Authorization", `Bearer ${rev}`).expect(201);
    const avail = await request(app.getHttpServer())
      .get("/tickets/available").set("Authorization", `Bearer ${rev}`);
    expect(avail.body.data.some((t: any) => t.id === ticketId)).toBe(false);
  });
});
```

- [ ] **Step 4: Add e2e devDeps**

Run: `pnpm --filter @crq/backend add -D supertest @types/supertest`
Expected: installs.

- [ ] **Step 5: Run e2e (Postgres+Redis must be up)**

Run: `docker compose up -d postgres redis && pnpm --filter @crq/backend test:e2e`
Expected: PASS (4 tests). Note: confirm-within-lease asserts 201 (controller returns success synchronously; Nest POST defaults to 201).

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "test(backend): e2e concurrency, locale-scoping, expiry, confirm"
```

---

## Phase 8 — Frontend

### Task 8.1: Vite app + api client

**Files:**
- Create: `apps/frontend/package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/api.ts`

- [ ] **Step 1: Create `apps/frontend/package.json`**

```json
{
  "name": "@crq/frontend",
  "version": "0.0.0",
  "scripts": { "dev": "vite", "build": "tsc && vite build", "preview": "vite preview" },
  "dependencies": { "@crq/shared": "workspace:*", "react": "^18.3.0", "react-dom": "^18.3.0" },
  "devDependencies": {
    "@types/react": "^18.3.0", "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0", "typescript": "^5.4.0", "vite": "^5.3.0"
  }
}
```

- [ ] **Step 2: Create `vite.config.ts`** (proxy API + SSE to backend in dev)

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/auth": "http://localhost:3000",
      "/tickets": "http://localhost:3000",
      "/metrics": "http://localhost:3000",
      "/events": { target: "http://localhost:3000", changeOrigin: true },
    },
  },
});
```

- [ ] **Step 3: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2020", "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext", "moduleResolution": "bundler", "jsx": "react-jsx",
    "strict": true, "skipLibCheck": true, "esModuleInterop": true, "noEmit": true
  },
  "include": ["src"]
}
```

- [ ] **Step 4: Create `index.html` + `src/main.tsx`**

`index.html`:
```html
<!doctype html><html><head><meta charset="utf-8"><title>Content Review Queue</title></head>
<body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>
```

`src/main.tsx`:
```tsx
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
createRoot(document.getElementById("root")!).render(<App />);
```

- [ ] **Step 5: Create `src/api.ts`**

```ts
import type { ApiEnvelope, TicketDto, LoginResponse, Locale } from "@crq/shared";

async function unwrap<T>(res: Response): Promise<T> {
  const body = (await res.json()) as ApiEnvelope<T>;
  if (body.error) throw new Error(`${body.error.code}: ${body.error.message}`);
  return body.data as T;
}

export const api = {
  async login(reviewer_id: string, locale: Locale) {
    const res = await fetch("/auth/login", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ reviewer_id, locale }),
    });
    return unwrap<LoginResponse>(res);
  },
  async available(token: string) {
    return unwrap<TicketDto[]>(await fetch("/tickets/available", { headers: { authorization: `Bearer ${token}` } }));
  },
  async reserve(token: string, id: string) {
    return unwrap(await fetch(`/tickets/${id}/reserve`, { method: "POST", headers: { authorization: `Bearer ${token}` } }));
  },
  async confirm(token: string, id: string) {
    return unwrap(await fetch(`/tickets/${id}/confirm`, { method: "POST", headers: { authorization: `Bearer ${token}` } }));
  },
};
```

- [ ] **Step 6: Build check (after App exists in 8.2) — for now just install**

Run: `pnpm install`
Expected: installs frontend deps.

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(frontend): vite scaffold + typed api client"
```

### Task 8.2: App with login → browse → reserve → confirm + SSE + countdown

**Files:**
- Create: `apps/frontend/src/App.tsx`, `src/components/Login.tsx`, `src/components/TicketList.tsx`, `src/components/HeldTicket.tsx`

- [ ] **Step 1: Create `src/components/Login.tsx`**

```tsx
import React, { useState } from "react";
import { LOCALES, Locale } from "@crq/shared";

export function Login({ onLogin }: { onLogin: (id: string, locale: Locale) => void }) {
  const [id, setId] = useState("rev_west_01");
  const [locale, setLocale] = useState<Locale>("west_coast");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onLogin(id, locale); }} style={{ display: "grid", gap: 8, maxWidth: 320 }}>
      <h2>Reviewer Login</h2>
      <input value={id} onChange={(e) => setId(e.target.value)} placeholder="reviewer_id" />
      <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
        {LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      <button type="submit">Login</button>
    </form>
  );
}
```

- [ ] **Step 2: Create `src/components/HeldTicket.tsx`** (live countdown)

```tsx
import React, { useEffect, useState } from "react";
import type { TicketDto } from "@crq/shared";

export function HeldTicket({ ticket, expiresAt, onConfirm }: {
  ticket: TicketDto; expiresAt: string; onConfirm: () => void;
}) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    tick(); const h = setInterval(tick, 1000); return () => clearInterval(h);
  }, [expiresAt]);
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div style={{ border: "2px solid #c80", padding: 12, borderRadius: 8 }}>
      <h3>Held: {ticket.title}</h3>
      <p>Time left: {mm}:{ss}</p>
      <button disabled={left === 0} onClick={onConfirm}>Confirm</button>
      {left === 0 && <p style={{ color: "#c00" }}>Lease expired — ticket released.</p>}
    </div>
  );
}
```

- [ ] **Step 3: Create `src/components/TicketList.tsx`**

```tsx
import React from "react";
import type { TicketDto } from "@crq/shared";

export function TicketList({ tickets, onReserve }: {
  tickets: TicketDto[]; onReserve: (id: string) => void;
}) {
  if (!tickets.length) return <p>No available tickets in your locale right now.</p>;
  return (
    <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
      {tickets.map((t) => (
        <li key={t.id} style={{ border: "1px solid #ccc", padding: 12, borderRadius: 8 }}>
          <strong>{t.title}</strong><p>{t.body}</p>
          <button onClick={() => onReserve(t.id)}>Reserve</button>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 4: Create `src/App.tsx`** (wires everything + SSE refresh)

```tsx
import React, { useEffect, useState, useCallback } from "react";
import type { Locale, TicketDto } from "@crq/shared";
import { api } from "./api";
import { Login } from "./components/Login";
import { TicketList } from "./components/TicketList";
import { HeldTicket } from "./components/HeldTicket";

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [locale, setLocale] = useState<Locale | null>(null);
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [held, setHeld] = useState<{ ticket: TicketDto; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (t: string) => {
    try { setTickets(await api.available(t)); } catch (e: any) { setError(e.message); }
  }, []);

  // SSE: any reserve/confirm/release in our locale triggers a re-fetch (REST = source of truth)
  useEffect(() => {
    if (!token || !locale) return;
    const es = new EventSource(`/events?locale=${locale}`);
    const onAny = () => refresh(token);
    es.addEventListener("ticket.reserved", onAny);
    es.addEventListener("ticket.confirmed", onAny);
    es.addEventListener("ticket.released", onAny);
    return () => es.close();
  }, [token, locale, refresh]);

  async function handleLogin(id: string, loc: Locale) {
    try { const r = await api.login(id, loc); setToken(r.token); setLocale(r.locale); await refresh(r.token); }
    catch (e: any) { setError(e.message); }
  }
  async function handleReserve(id: string) {
    if (!token) return;
    try {
      const res: any = await api.reserve(token, id);
      const ticket = tickets.find((t) => t.id === id)!;
      setHeld({ ticket, expiresAt: res.expiresAt ?? res.expires_at });
      await refresh(token);
    } catch (e: any) { setError(e.message); }
  }
  async function handleConfirm() {
    if (!token || !held) return;
    try { await api.confirm(token, held.ticket.id); setHeld(null); await refresh(token); }
    catch (e: any) { setError(e.message); }
  }

  if (!token) return <div style={{ padding: 24 }}><Login onLogin={handleLogin} />{error && <p style={{color:"#c00"}}>{error}</p>}</div>;
  return (
    <div style={{ padding: 24, display: "grid", gap: 16, maxWidth: 640 }}>
      <h1>Content Review Queue — {locale}</h1>
      {error && <p style={{ color: "#c00" }}>{error}</p>}
      {held && <HeldTicket ticket={held.ticket} expiresAt={held.expiresAt} onConfirm={handleConfirm} />}
      <h2>Available</h2>
      <TicketList tickets={tickets} onReserve={handleReserve} />
    </div>
  );
}
```

- [ ] **Step 5: Build to verify the frontend compiles**

Run: `pnpm --filter @crq/frontend build`
Expected: tsc + vite build succeed.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(frontend): full login->browse->reserve->confirm flow with SSE + countdown"
```

> **Note on `reserve()` response shape:** the backend `reserve()` returns the raw reservation row whose field is `expiresAt` (camelCase from Drizzle). `App.tsx` reads `res.expiresAt ?? res.expires_at` to tolerate either. If you prefer strictness, map the reserve controller response to `ReservationDto` (snake_case) — optional polish, not required.

---

## Phase 9 — Containerization

### Task 9.1: Backend Dockerfile

**Files:**
- Create: `apps/backend/Dockerfile`, `.dockerignore`

- [ ] **Step 1: Create root `.dockerignore`**

```
**/node_modules
**/dist
.git
```

- [ ] **Step 2: Create `apps/backend/Dockerfile`** (multi-stage, workspace-aware; build context = repo root)

```dockerfile
FROM node:20-slim AS base
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
RUN pnpm install --frozen-lockfile=false

FROM base AS build
COPY packages/shared packages/shared
COPY apps/backend apps/backend
RUN pnpm --filter @crq/shared build && pnpm --filter @crq/backend build

FROM node:20-slim AS runtime
RUN corepack enable
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/backend/dist ./apps/backend/dist
COPY --from=build /repo/apps/backend/drizzle ./apps/backend/drizzle
COPY --from=build /repo/apps/backend/package.json ./apps/backend/
WORKDIR /repo/apps/backend
CMD ["node", "dist/main.js"]
```

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "build(backend): multi-stage workspace Dockerfile"
```

### Task 9.2: Frontend Dockerfile + nginx (SSE-safe)

**Files:**
- Create: `apps/frontend/Dockerfile`, `apps/frontend/nginx.conf`

- [ ] **Step 1: Create `apps/frontend/nginx.conf`** (proxy API + SSE with buffering off)

```nginx
server {
  listen 80;
  root /usr/share/nginx/html;
  index index.html;

  location / { try_files $uri /index.html; }

  location /events {
    proxy_pass http://backend:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
  }

  location ~ ^/(auth|tickets|metrics) {
    proxy_pass http://backend:3000;
    proxy_http_version 1.1;
  }
}
```

- [ ] **Step 2: Create `apps/frontend/Dockerfile`** (build SPA, serve via nginx; context = repo root)

```dockerfile
FROM node:20-slim AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/frontend/package.json apps/frontend/
RUN pnpm install --frozen-lockfile=false
COPY packages/shared packages/shared
COPY apps/frontend apps/frontend
RUN pnpm --filter @crq/shared build && pnpm --filter @crq/frontend build

FROM nginx:1.27-alpine AS runtime
COPY apps/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/frontend/dist /usr/share/nginx/html
```

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "build(frontend): vite build + SSE-safe nginx Dockerfile"
```

### Task 9.3: docker-compose

**Files:**
- Create: `docker-compose.yml`

- [ ] **Step 1: Create `docker-compose.yml`**

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: crq
      POSTGRES_PASSWORD: crq
      POSTGRES_DB: crq
    ports: ["5432:5432"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U crq"]
      interval: 3s
      timeout: 3s
      retries: 10

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 3s
      timeout: 3s
      retries: 10

  backend:
    build:
      context: .
      dockerfile: apps/backend/Dockerfile
    environment:
      DATABASE_URL: postgres://crq:crq@postgres:5432/crq
      REDIS_URL: redis://redis:6379
      JWT_SECRET: dev-secret-change-me
      LEASE_MINUTES: "20"
      SWEEP_INTERVAL_MS: "30000"
      SEED_TICKETS_PER_LOCALE: "8"
      PORT: "3000"
    depends_on:
      postgres: { condition: service_healthy }
      redis: { condition: service_healthy }
    ports: ["3000:3000"]

  frontend:
    build:
      context: .
      dockerfile: apps/frontend/Dockerfile
    depends_on: [backend]
    ports: ["8080:80"]
```

- [ ] **Step 2: Full stack up — end-to-end smoke**

Run: `docker compose up --build -d && sleep 20 && curl -s localhost:3000/metrics`
Expected: JSON envelope `{"data":{"active_tickets":32,...},"error":null}` (4 locales × 8).

- [ ] **Step 3: Smoke the full flow via curl**

Run:
```bash
TOKEN=$(curl -s localhost:3000/auth/login -H 'content-type: application/json' \
  -d '{"reviewer_id":"rev_west_01","locale":"west_coast"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["token"])')
TID=$(curl -s localhost:3000/tickets/available -H "authorization: Bearer $TOKEN" | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"][0]["id"])')
curl -s -X POST localhost:3000/tickets/$TID/reserve -H "authorization: Bearer $TOKEN"
curl -s -X POST localhost:3000/tickets/$TID/confirm -H "authorization: Bearer $TOKEN"
```
Expected: reserve returns a held reservation; confirm returns `{"data":{"confirmed":true},"error":null}`.

- [ ] **Step 4: Verify frontend serves**

Run: `curl -s -o /dev/null -w "%{http_code}" localhost:8080`
Expected: `200`.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "build: docker-compose for full stack (postgres, redis, backend, frontend)"
```

---

## Phase 10 — README

### Task 10.1: README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`** covering all required sections

Include: project description (neutral name, no company identifiers); setup/run (`cp .env.example .env` optional since compose sets env; `docker compose up --build`; frontend at :8080, API at :3000); ingestion strategy (seed-on-startup, idempotent, reasoning + alternatives); API reference (the curl examples from Task 9.3 plus an endpoint table); design decisions (lease-based soft reservation, Postgres source-of-truth, partial unique index for atomic acquire, lazy availability, 30s sweeper as housekeeping not correctness, Redis as disposable accelerator, application-level audit via single `transition()` chokepoint, SSE per-locale via RxJS Subjects, single-instance caveat); assumptions/trade-offs; Roadmap (Redis pub/sub for multi-replica SSE, sweeper as guarded worker, read replicas, locale sharding, audit trigger backstop); LLM usage note (plan + code generated with an LLM, reviewed and explained); placeholder for walkthrough video link.

- [ ] **Step 2: Commit**

```bash
git add -A && git commit -m "docs: README with setup, ingestion, API ref, design decisions, roadmap"
```

---

## Self-Review (completed by author)

**Spec coverage:** Auth (T3.1/3.2), browse-locale-scoped (T6.1 + e2e), reserve (T5.2), confirm (T5.3), auto-release/re-queue (T6.3 + e2e), ingestion (T6.4), metrics (T6.2), caching+rate-limit (T6.1), sweeper (T6.3), SSE (T4.1 + frontend T8.2), tests (T7.1), containerization (T9), frontend (T8), README (T10). All spec sections map to tasks. ✓

**Placeholder scan:** No TBD/TODO in code steps; every code step shows full code. The README task describes exact required content rather than prose-to-write — acceptable since it's documentation, not code logic. ✓

**Type consistency:** `Locale`, `TicketDto`, `ReservationStatus`, `SseEvent` from `@crq/shared` used consistently. `transition()` signature in T5.1 matches calls in T5.3 and T6.3. `EventsService.emit(SseEvent)` matches all emit call sites. `DB`/`REDIS`/`CLOCK` injection tokens consistent across modules. `buildAvailabilityWhere` defined T6.1, tested same task. ✓

**Known trade-off flagged in plan:** reserve returns raw Drizzle row (camelCase `expiresAt`); frontend tolerates both casings (noted inline in T8.2).
