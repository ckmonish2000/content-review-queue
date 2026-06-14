import { and, eq, sql } from "drizzle-orm";
import type { ReservationStatus } from "@crq/shared";
import type { Db, Executor } from "../client";
import { reservations } from "../schema";

export class ReservationsRepository {
  constructor(private db: Db) {}

  /** Insert a held reservation. Throws pg error 23505 if the partial unique index is violated. */
  async insertHeld(
    args: { ticketId: string; reviewerId: string; expiresAt: Date; heldAt: Date },
    exec: Executor = this.db,
  ) {
    const [row] = await exec
      .insert(reservations)
      .values({
        ticketId: args.ticketId,
        reviewerId: args.reviewerId,
        status: "held",
        expiresAt: args.expiresAt,
        heldAt: args.heldAt,
      })
      .returning();
    return row;
  }

  /** Lock the held reservation for a ticket FOR UPDATE. */
  async lockHeldByTicket(ticketId: string, exec: Executor = this.db) {
    const [row] = await exec
      .select()
      .from(reservations)
      .where(and(eq(reservations.ticketId, ticketId), eq(reservations.status, "held")))
      .for("update");
    return row;
  }

  /** Update status (+ set confirmed_at/released_at when relevant). */
  async updateStatus(
    reservationId: string,
    to: ReservationStatus,
    at: Date,
    exec: Executor = this.db,
  ) {
    const set: Record<string, unknown> = { status: to };
    if (to === "confirmed") set.confirmedAt = at;
    if (to === "released") set.releasedAt = at;
    await exec.update(reservations).set(set).where(eq(reservations.id, reservationId)).returning();
  }

  /** Rows whose held lease has expired at/before `now`, with their ticket locale. */
  async findExpiredHeld(
    now: Date,
    exec: Executor = this.db,
  ): Promise<{ id: string; ticketId: string; reviewerId: string; locale: string }[]> {
    const res: any = await exec.execute(sql`
      select r.id, r.ticket_id as "ticketId", r.reviewer_id as "reviewerId", t.locale
      from reservations r join tickets t on t.id = r.ticket_id
      where r.status = 'held' and r.expires_at <= ${now}`);
    return Array.isArray(res) ? res : (res.rows ?? []);
  }

  /** A reviewer's active held reservations (not expired), joined with ticket title/body. */
  async findHeldByReviewer(
    reviewerId: string,
    now: Date,
    exec: Executor = this.db,
  ): Promise<
    {
      reservationId: string;
      ticketId: string;
      title: string;
      body: string;
      locale: string;
      status: string;
      expiresAt: Date;
      heldAt: Date;
    }[]
  > {
    const res: any = await exec.execute(sql`
      select r.id as "reservationId", r.ticket_id as "ticketId",
             t.title, t.body, t.locale, r.status,
             r.expires_at as "expiresAt", r.held_at as "heldAt"
      from reservations r join tickets t on t.id = r.ticket_id
      where r.reviewer_id = ${reviewerId}
        and r.status = 'held'
        and r.expires_at > ${now}
      order by r.expires_at asc`);
    return Array.isArray(res) ? res : (res.rows ?? []);
  }

  /** A reviewer's confirmed reservations, joined with ticket title/body. */
  async findConfirmedByReviewer(
    reviewerId: string,
    exec: Executor = this.db,
  ): Promise<
    {
      reservationId: string;
      ticketId: string;
      title: string;
      body: string;
      locale: string;
      status: string;
      expiresAt: Date;
      heldAt: Date;
      confirmedAt: Date | null;
    }[]
  > {
    const res: any = await exec.execute(sql`
      select r.id as "reservationId", r.ticket_id as "ticketId",
             t.title, t.body, t.locale, r.status,
             r.expires_at as "expiresAt", r.held_at as "heldAt", r.confirmed_at as "confirmedAt"
      from reservations r join tickets t on t.id = r.ticket_id
      where r.reviewer_id = ${reviewerId}
        and r.status = 'confirmed'
      order by r.confirmed_at desc`);
    return Array.isArray(res) ? res : (res.rows ?? []);
  }

  async countByStatus(status: ReservationStatus, exec: Executor = this.db): Promise<number> {
    const [{ c }] = await exec
      .select({ c: sql<number>`count(*)::int` })
      .from(reservations)
      .where(eq(reservations.status, status));
    return Number(c);
  }
}
