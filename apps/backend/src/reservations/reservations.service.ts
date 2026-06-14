import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  Locale,
  ReservationDto,
  ReservationStatus,
  ReservationWithTicketDto,
} from "@crq/shared";
import {
  Db,
  Executor,
  ReservationsRepository,
  ReservationLogsRepository,
  TicketsRepository,
} from "@crq/db";
import { DB } from "../database/database.module";
import { CacheService } from "@crq/redis";
import { EventsService } from "../events/events.service";
import {
  CLOCK,
  Clock,
  ReserveConflict,
  WrongLocale,
  TicketNotAvailable,
  LeaseExpired,
} from "@crq/common";
import type { AppConfig } from "../config/configuration";

type Reason = "reserve" | "confirm" | "expired_sweep";

interface TransitionArgs {
  reservationId: string;
  ticketId: string;
  reviewerId: string;
  from: ReservationStatus | null;
  to: ReservationStatus;
  reason: Reason;
}

@Injectable()
export class ReservationsService {
  constructor(
    @Inject(DB) private db: Db,
    private reservationsRepo: ReservationsRepository,
    private logsRepo: ReservationLogsRepository,
    private ticketsRepo: TicketsRepository,
    private cache: CacheService,
    private events: EventsService,
    private config: ConfigService,
    @Inject(CLOCK) private clock?: Clock,
  ) {}

  /** Single chokepoint: status update + audit log, in one tx (the passed executor). */
  async transition(exec: Executor, a: TransitionArgs): Promise<void> {
    await this.reservationsRepo.updateStatus(
      a.reservationId,
      a.to,
      this.clock?.now() ?? new Date(),
      exec,
    );
    await this.logsRepo.append(
      {
        reservationId: a.reservationId,
        ticketId: a.ticketId,
        reviewerId: a.reviewerId,
        fromStatus: a.from,
        toStatus: a.to,
        reason: a.reason,
      },
      exec,
    );
  }

  async reserve(
    ticketId: string,
    reviewer: { id: string; locale: Locale },
  ): Promise<ReservationDto> {
    const leaseMs = this.config.get<AppConfig>("app")!.leaseMinutes * 60_000;
    const now = this.clock?.now() ?? new Date();
    const expiresAt = new Date(now.getTime() + leaseMs);

    const result = await this.db.transaction(async (tx) => {
      const ticket = await this.ticketsRepo.lockById(ticketId, tx);
      if (!ticket || ticket.status !== "active") throw new TicketNotAvailable();
      if (ticket.locale !== reviewer.locale) throw new WrongLocale();

      let inserted;
      try {
        inserted = await this.reservationsRepo.insertHeld(
          { ticketId, reviewerId: reviewer.id, expiresAt, heldAt: now },
          tx,
        );
      } catch (e: any) {
        if (e?.code === "23505") throw new ReserveConflict();
        throw e;
      }
      await this.logsRepo.append(
        {
          reservationId: inserted.id,
          ticketId,
          reviewerId: reviewer.id,
          fromStatus: null,
          toStatus: "held",
          reason: "reserve",
        },
        tx,
      );
      return inserted;
    });

    await this.cache.invalidateLocale(reviewer.locale);
    this.events.emit({
      type: "ticket.reserved",
      locale: reviewer.locale,
      ticket_id: ticketId,
      at: now.toISOString(),
    });
    return {
      id: result.id,
      ticket_id: result.ticketId,
      reviewer_id: result.reviewerId,
      status: result.status,
      expires_at: result.expiresAt.toISOString(),
      held_at: result.heldAt.toISOString(),
    };
  }

  async listHeldForReviewer(reviewerId: string): Promise<ReservationWithTicketDto[]> {
    const now = this.clock?.now() ?? new Date();
    const rows = await this.reservationsRepo.findHeldByReviewer(reviewerId, now);
    return rows.map((r) => ({
      reservation_id: r.reservationId,
      ticket_id: r.ticketId,
      title: r.title,
      body: r.body,
      locale: r.locale as any,
      status: r.status as any,
      // raw sql execute can return timestamptz as a string; normalize via Date
      expires_at: new Date(r.expiresAt).toISOString(),
      held_at: new Date(r.heldAt).toISOString(),
    }));
  }

  async listConfirmedForReviewer(reviewerId: string): Promise<ReservationWithTicketDto[]> {
    const rows = await this.reservationsRepo.findConfirmedByReviewer(reviewerId);
    return rows.map((r) => ({
      reservation_id: r.reservationId,
      ticket_id: r.ticketId,
      title: r.title,
      body: r.body,
      locale: r.locale as any,
      status: r.status as any,
      expires_at: new Date(r.expiresAt).toISOString(),
      held_at: new Date(r.heldAt).toISOString(),
      confirmed_at: r.confirmedAt ? new Date(r.confirmedAt).toISOString() : undefined,
    }));
  }

  async confirm(ticketId: string, reviewer: { id: string; locale: Locale }) {
    const now = this.clock?.now() ?? new Date();
    await this.db.transaction(async (tx) => {
      const res = await this.reservationsRepo.lockHeldByTicket(ticketId, tx);
      if (!res)
        throw new NotFoundException({
          code: "NO_HELD_RESERVATION",
          message: "No held reservation",
        });
      if (res.reviewerId !== reviewer.id)
        throw new ForbiddenException({ code: "NOT_OWNER", message: "Not your reservation" });
      if (res.expiresAt.getTime() <= now.getTime()) throw new LeaseExpired();
      await this.transition(tx, {
        reservationId: res.id,
        ticketId,
        reviewerId: reviewer.id,
        from: "held",
        to: "confirmed",
        reason: "confirm",
      });
    });
    await this.cache.invalidateLocale(reviewer.locale);
    this.events.emit({
      type: "ticket.confirmed",
      locale: reviewer.locale,
      ticket_id: ticketId,
      at: now.toISOString(),
    });
  }
}
