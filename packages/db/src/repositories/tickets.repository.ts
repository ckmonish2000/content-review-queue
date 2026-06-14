import { and, eq, sql } from "drizzle-orm";
import type { Locale, TicketDto } from "@crq/shared";
import type { Db, Executor } from "../client";
import { tickets, reservations } from "../schema";

/** A ticket is available if active, in-locale, and has no held-unexpired or confirmed reservation. */
export function availabilityWhere(locale: Locale, now: Date) {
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

function toDto(r: typeof tickets.$inferSelect): TicketDto {
  return {
    id: r.id,
    locale: r.locale,
    title: r.title,
    body: r.body,
    status: r.status,
    created_at: r.createdAt.toISOString(),
  };
}

export class TicketsRepository {
  constructor(private db: Db) {}

  async findAvailable(locale: Locale, now: Date, exec: Executor = this.db): Promise<TicketDto[]> {
    const rows = await exec.select().from(tickets).where(availabilityWhere(locale, now));
    return rows.map(toDto);
  }

  async countAvailable(locale: Locale, now: Date, exec: Executor = this.db): Promise<number> {
    const [{ c }] = await exec
      .select({ c: sql<number>`count(*)::int` })
      .from(tickets)
      .where(availabilityWhere(locale, now));
    return Number(c);
  }

  async countActive(exec: Executor = this.db): Promise<number> {
    const [{ c }] = await exec
      .select({ c: sql<number>`count(*)::int` })
      .from(tickets)
      .where(eq(tickets.status, "active"));
    return Number(c);
  }

  /** Lock a ticket row FOR UPDATE; returns the row or undefined. */
  async lockById(ticketId: string, exec: Executor = this.db) {
    const [row] = await exec.select().from(tickets).where(eq(tickets.id, ticketId)).for("update");
    return row;
  }

  async count(exec: Executor = this.db): Promise<number> {
    const [{ c }] = await exec.select({ c: sql<number>`count(*)::int` }).from(tickets);
    return Number(c);
  }

  async insertMany(
    values: { locale: Locale; title: string; body: string }[],
    exec: Executor = this.db,
  ) {
    await exec.insert(tickets).values(values);
  }
}
