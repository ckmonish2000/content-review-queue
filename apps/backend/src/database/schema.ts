import {
  pgTable, pgEnum, uuid, text, timestamp, uniqueIndex, index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const localeEnum = pgEnum("locale", ["west_coast", "east_coast", "midwest", "south"]);
export const ticketStatusEnum = pgEnum("ticket_status", ["active", "completed"]);
export const reservationStatusEnum = pgEnum("reservation_status", ["held", "confirmed", "released"]);
export const transitionReasonEnum = pgEnum("transition_reason", ["reserve", "confirm", "expired_sweep"]);

export const reviewers = pgTable("reviewers", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().unique(),
  locale: localeEnum("locale").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tickets = pgTable("tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  locale: localeEnum("locale").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: ticketStatusEnum("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ localeStatusIdx: index("tickets_locale_status_idx").on(t.locale, t.status) }));

export const reservations = pgTable("reservations", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id),
  reviewerId: uuid("reviewer_id").notNull().references(() => reviewers.id),
  status: reservationStatusEnum("status").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  heldAt: timestamp("held_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  releasedAt: timestamp("released_at", { withTimezone: true }),
}, (t) => ({
  oneHeldPerTicket: uniqueIndex("reservations_one_held_per_ticket")
    .on(t.ticketId).where(sql`${t.status} = 'held'`),
  ticketIdx: index("reservations_ticket_idx").on(t.ticketId),
}));

export const reservationLogs = pgTable("reservation_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  reservationId: uuid("reservation_id").notNull().references(() => reservations.id),
  ticketId: uuid("ticket_id").notNull(),
  reviewerId: uuid("reviewer_id").notNull(),
  fromStatus: reservationStatusEnum("from_status"),
  toStatus: reservationStatusEnum("to_status").notNull(),
  reason: transitionReasonEnum("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
