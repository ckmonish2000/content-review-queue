import { pgTable, uuid, text, timestamp, index } from "drizzle-orm/pg-core";
import { localeEnum, ticketStatusEnum } from "./enums";

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locale: localeEnum("locale").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    status: ticketStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ localeStatusIdx: index("tickets_locale_status_idx").on(t.locale, t.status) }),
);
