import React from "react";
import type { TicketDto } from "@crq/shared";

export function TicketList({ tickets, onReserve }: {
  tickets: TicketDto[]; onReserve: (id: string) => void;
}) {
  if (!tickets.length) return <p>No available tickets in your locale right now.</p>;
  return (
    <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
      {tickets.map((t) => (
        <li key={t.id} style={{ border: "1px solid #ccc", padding: 12, borderRadius: 8 }}>
          <strong>{t.title}</strong><p>{t.body}</p>
          <button onClick={() => onReserve(t.id)}>Reserve</button>
        </li>
      ))}
    </ul>
  );
}
