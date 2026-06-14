import type { Locale } from "./locales";

export type SseEventType =
  | "ticket.reserved"
  | "ticket.confirmed"
  | "ticket.released";

export interface SseEvent {
  type: SseEventType;
  locale: Locale;
  ticket_id: string;
  at: string;
}
