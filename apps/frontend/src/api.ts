import type {
  ApiEnvelope,
  TicketDto,
  LoginResponse,
  Locale,
  ReservationDto,
  ReservationWithTicketDto,
} from "@crq/shared";

async function unwrap<T>(res: Response): Promise<T> {
  const body = (await res.json()) as ApiEnvelope<T>;
  if (body.error) throw new Error(`${body.error.code}: ${body.error.message}`);
  return body.data as T;
}

export const api = {
  async login(reviewer_id: string, locale: Locale) {
    const res = await fetch("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reviewer_id, locale }),
    });
    return unwrap<LoginResponse>(res);
  },
  async available(token: string) {
    return unwrap<TicketDto[]>(
      await fetch("/tickets/available", { headers: { authorization: `Bearer ${token}` } }),
    );
  },
  async reserve(token: string, id: string) {
    return unwrap<ReservationDto>(
      await fetch(`/tickets/${id}/reserve`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  },
  async confirm(token: string, id: string) {
    return unwrap<ReservationDto>(
      await fetch(`/tickets/${id}/confirm`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  },
  async heldReservations(token: string) {
    return unwrap<ReservationWithTicketDto[]>(
      await fetch("/reservations?status=held", { headers: { authorization: `Bearer ${token}` } }),
    );
  },
  async confirmedReservations(token: string) {
    return unwrap<ReservationWithTicketDto[]>(
      await fetch("/reservations?status=confirmed", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  },
};
