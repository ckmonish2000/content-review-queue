import { pgTable, uuid, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { reservationStatusEnum } from "./enums";
import { tickets } from "./tickets";
import { reviewers } from "./reviewers";

export const reservations = pgTable(
  "reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => reviewers.id),
    status: reservationStatusEnum("status").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    heldAt: timestamp("held_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
  },
  (t) => ({
    oneHeldPerTicket: uniqueIndex("reservations_one_held_per_ticket")
      .on(t.ticketId)
      .where(sql`${t.status} = 'held'`),
    ticketIdx: index("reservations_ticket_idx").on(t.ticketId),
  }),
);
