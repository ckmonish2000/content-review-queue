import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import type { Locale, ReservationStatus, ReservationDto } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { REDIS } from "../redis/redis.module";
import { EventsService } from "../events/events.service";
import { CLOCK, Clock } from "../config/clock";
import { tickets, reservations, reservationLogs } from "../database/schema";
import { ReserveConflict, WrongLocale, TicketNotAvailable, LeaseExpired } from "../common/errors";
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
    @Inject(CLOCK) private clock?: Clock,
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

  async reserve(ticketId: string, reviewer: { id: string; locale: Locale }): Promise<ReservationDto> {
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
        if (e?.code === "23505") throw new ReserveConflict();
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
    return {
      id: result.id,
      ticket_id: result.ticketId,
      reviewer_id: result.reviewerId,
      status: result.status,
      expires_at: result.expiresAt.toISOString(),
      held_at: result.heldAt.toISOString(),
    };
  }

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
}
