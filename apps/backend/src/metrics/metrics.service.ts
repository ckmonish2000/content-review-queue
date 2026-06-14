import { Inject, Injectable } from "@nestjs/common";
import { eq, sql } from "drizzle-orm";
import { LOCALES, MetricsDto, Locale } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { tickets, reservations } from "../database/schema";
import { CLOCK, Clock } from "../config/clock";
import { buildAvailabilityWhere } from "../tickets/tickets.service";

@Injectable()
export class MetricsService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  async metrics(): Promise<MetricsDto> {
    const countWhere = async (table: any, where: any) =>
      Number((await this.db.select({ c: sql<number>`count(*)::int` }).from(table).where(where))[0].c);

    const active = await countWhere(tickets, eq(tickets.status, "active"));
    const held = await countWhere(reservations, eq(reservations.status, "held"));
    const confirmed = await countWhere(reservations, eq(reservations.status, "confirmed"));
    const released = await countWhere(reservations, eq(reservations.status, "released"));

    const now = this.clock.now();
    const available_by_locale = {} as Record<Locale, number>;
    for (const l of LOCALES) {
      available_by_locale[l] = await countWhere(tickets, buildAvailabilityWhere(l, now));
    }
    return { active_tickets: active, held, confirmed, released, available_by_locale };
  }
}
