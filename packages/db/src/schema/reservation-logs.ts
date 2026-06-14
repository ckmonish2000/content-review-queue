import { pgTable, uuid, timestamp } from "drizzle-orm/pg-core";
import { reservationStatusEnum, transitionReasonEnum } from "./enums";
import { reservations } from "./reservations";

export const reservationLogs = pgTable("reservation_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  reservationId: uuid("reservation_id")
    .notNull()
    .references(() => reservations.id),
  ticketId: uuid("ticket_id").notNull(),
  reviewerId: uuid("reviewer_id").notNull(),
  fromStatus: reservationStatusEnum("from_status"),
  toStatus: reservationStatusEnum("to_status").notNull(),
  reason: transitionReasonEnum("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
