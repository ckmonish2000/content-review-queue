import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";
import { localeEnum } from "./enums";

export const reviewers = pgTable("reviewers", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().unique(),
  locale: localeEnum("locale").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
