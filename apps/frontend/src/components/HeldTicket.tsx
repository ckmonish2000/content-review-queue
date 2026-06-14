import React, { useEffect, useState } from "react";
import type { TicketDto } from "@crq/shared";

export function HeldTicket({ ticket, expires_at, onConfirm }: {
  ticket: TicketDto; expires_at: string; onConfirm: () => void;
}) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(expires_at).getTime() - Date.now()) / 1000)));
    tick(); const h = setInterval(tick, 1000); return () => clearInterval(h);
  }, [expires_at]);
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div style={{ border: "2px solid #c80", padding: 12, borderRadius: 8 }}>
      <h3>Held: {ticket.title}</h3>
      <p>Time left: {mm}:{ss}</p>
      <button disabled={left === 0} onClick={onConfirm}>Confirm</button>
      {left === 0 && <p style={{ color: "#c00" }}>Lease expired — ticket released.</p>}
    </div>
  );
}
