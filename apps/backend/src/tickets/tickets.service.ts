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
      and (
        (r.status = 'held' and r.expires_at > ${now})
        or r.status = 'confirmed'
      ))`,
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
