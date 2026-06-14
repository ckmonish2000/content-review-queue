import React from "react";
import type { ReservationWithTicketDto } from "@crq/shared";
import { Countdown } from "./Countdown";

export function ReservedList({
  reservations,
  onConfirm,
}: {
  reservations: ReservationWithTicketDto[];
  onConfirm: (ticketId: string) => void;
}) {
  if (!reservations.length) return <div className="empty">You have no active reservations.</div>;
  return (
    <div className="grid">
      {reservations.map((r) => (
        <div className="card held" key={r.reservation_id}>
          <h3>{r.title}</h3>
          <p>{r.body}</p>
          <div className="row">
            <Countdown expiresAt={r.expires_at} />
            <button className="btn good" onClick={() => onConfirm(r.ticket_id)}>
              Confirm
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
