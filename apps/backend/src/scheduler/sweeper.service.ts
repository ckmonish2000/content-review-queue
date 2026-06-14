import { Inject, Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { Db, ReservationsRepository } from "@crq/db";
import { DB } from "../database/database.module";
import { ReservationsService } from "../reservations/reservations.service";
import { EventsService } from "../events/events.service";
import { REDIS } from "../redis/redis.module";
import { CLOCK, Clock } from "@crq/common";
import Redis from "ioredis";

@Injectable()
export class SweeperService {
  private readonly log = new Logger("Sweeper");
  constructor(
    @Inject(DB) private db: Db,
    private reservationsRepo: ReservationsRepository,
    private reservations: ReservationsService,
    private events: EventsService,
    @Inject(REDIS) private redis: Redis,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  @Interval(Number(process.env.SWEEP_INTERVAL_MS ?? 30000))
  async tick() { await this.sweep(); }

  async sweep(): Promise<void> {
    const now = this.clock.now();
    const expired = await this.reservationsRepo.findExpiredHeld(now);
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
      this.events.emit({ type: "ticket.released", locale: row.locale as any, ticket_id: row.ticketId, at: now.toISOString() });
    }
    this.log.log(`released ${expired.length} expired reservation(s)`);
  }
}
