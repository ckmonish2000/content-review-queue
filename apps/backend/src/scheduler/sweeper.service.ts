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
    const res: any = await this.db.execute(sql`
      select r.id, r.ticket_id as "ticketId", r.reviewer_id as "reviewerId", t.locale
      from reservations r join tickets t on t.id = r.ticket_id
      where r.status = 'held' and r.expires_at <= ${now}`);
    const expired: any[] = Array.isArray(res) ? res : res.rows ?? [];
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
