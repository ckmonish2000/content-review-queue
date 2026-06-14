import { pgEnum } from "drizzle-orm/pg-core";
export const localeEnum = pgEnum("locale", ["west_coast", "east_coast", "midwest", "south"]);
export const ticketStatusEnum = pgEnum("ticket_status", ["active", "completed"]);
export const reservationStatusEnum = pgEnum("reservation_status", [
  "held",
  "confirmed",
  "released",
]);
export const transitionReasonEnum = pgEnum("transition_reason", [
  "reserve",
  "confirm",
  "expired_sweep",
]);
