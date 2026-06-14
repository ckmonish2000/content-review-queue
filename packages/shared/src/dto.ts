import type { Locale } from "./locales";

export type TicketStatus = "active" | "completed";
export type ReservationStatus = "held" | "confirmed" | "released";

export interface LoginDto {
  reviewer_id: string;
  locale: Locale;
}
export interface LoginResponse {
  token: string;
  reviewer_id: string;
  locale: Locale;
}

export interface TicketDto {
  id: string;
  locale: Locale;
  title: string;
  body: string;
  status: TicketStatus;
  created_at: string;
}

export interface ReservationDto {
  id: string;
  ticket_id: string;
  reviewer_id: string;
  status: ReservationStatus;
  expires_at: string;
  held_at: string;
}

export interface ReservationWithTicketDto {
  reservation_id: string;
  ticket_id: string;
  title: string;
  body: string;
  locale: Locale;
  status: ReservationStatus;
  expires_at: string;
  held_at: string;
  confirmed_at?: string;
}

export interface MetricsDto {
  active_tickets: number;
  held: number;
  confirmed: number;
  released: number;
  available_by_locale: Record<Locale, number>;
}

export type ApiEnvelope<T> =
  | { data: T; error: null }
  | { data: null; error: { code: string; message: string } };
