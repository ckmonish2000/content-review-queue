import React from "react";
import type { TicketDto } from "@crq/shared";

export function TicketList({
  tickets,
  onReserve,
}: {
  tickets: TicketDto[];
  onReserve: (id: string) => void;
}) {
  if (!tickets.length)
    return <div className="empty">No available tickets in your locale right now.</div>;
  return (
    <div className="grid">
      {tickets.map((t) => (
        <div className="card" key={t.id}>
          <h3>{t.title}</h3>
          <p>{t.body}</p>
          <div className="row">
            <span className="badge">{t.locale.replace("_", " ")}</span>
            <button className="btn" onClick={() => onReserve(t.id)}>
              Reserve
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
