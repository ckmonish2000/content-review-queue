import { Inject, Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { Db, ReservationsRepository } from "@crq/db";
import { DB } from "../database/database.module";
import { ReservationsService } from "../reservations/reservations.service";
import { EventsService } from "../events/events.service";
import { CacheService } from "@crq/redis";
import { CLOCK, Clock } from "@crq/common";
import type { Locale } from "@crq/shared";

@Injectable()
export class SweeperService {
  private readonly log = new Logger("Sweeper");
  constructor(
    @Inject(DB) private db: Db,
    private reservationsRepo: ReservationsRepository,
    private reservations: ReservationsService,
    private events: EventsService,
    private cache: CacheService,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  // NOTE: @Interval() decorators are evaluated at class-load time, before the DI
  // container exists. ConfigService cannot be injected here, so we read process.env
  // directly. ConfigModule.forRoot() populates process.env from .env early enough
  // that this works correctly for both local and Docker deployments.
  @Interval(Number(process.env.SWEEP_INTERVAL_MS ?? 30000))
  async tick() {
    await this.sweep();
  }

  async sweep(): Promise<void> {
    const now = this.clock.now();
    const expired = await this.reservationsRepo.findExpiredHeld(now);
    if (!expired.length) return;

    await this.db.transaction(async (tx) => {
      for (const row of expired) {
        await this.reservations.transition(tx, {
          reservationId: row.id,
          ticketId: row.ticketId,
          reviewerId: row.reviewerId,
          from: "held",
          to: "released",
          reason: "expired_sweep",
        });
      }
    });

    const locales = new Set(expired.map((r) => r.locale as Locale));
    await this.cache.invalidateLocales(locales);
    for (const row of expired) {
      this.events.emit({
        type: "ticket.released",
        locale: row.locale as any,
        ticket_id: row.ticketId,
        at: now.toISOString(),
      });
    }
    this.log.log(`released ${expired.length} expired reservation(s)`);
  }
}
