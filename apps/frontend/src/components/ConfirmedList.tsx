import React from "react";
import type { ReservationWithTicketDto } from "@crq/shared";

function formatTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function ConfirmedList({ reservations }: { reservations: ReservationWithTicketDto[] }) {
  if (!reservations.length)
    return (
      <div className="empty">
        No confirmed tickets yet. Confirm a reserved ticket to see it here.
      </div>
    );
  return (
    <div className="grid">
      {reservations.map((r) => (
        <div className="card confirmed" key={r.reservation_id}>
          <h3>{r.title}</h3>
          <p>{r.body}</p>
          <div className="row">
            <span className="badge">{r.locale.replace("_", " ")}</span>
            <span className="meta">Confirmed {formatTime(r.confirmed_at)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
