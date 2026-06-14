import React, { useEffect, useState, useCallback } from "react";
import type { Locale, TicketDto } from "@crq/shared";
import { api } from "./api";
import { Login } from "./components/Login";
import { TicketList } from "./components/TicketList";
import { HeldTicket } from "./components/HeldTicket";

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [locale, setLocale] = useState<Locale | null>(null);
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [held, setHeld] = useState<{ ticket: TicketDto; expires_at: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (t: string) => {
    try { setTickets(await api.available(t)); } catch (e: unknown) { setError((e as Error).message); }
  }, []);

  useEffect(() => {
    if (!token || !locale) return;
    const es = new EventSource(`/events?locale=${locale}`);
    const onAny = () => refresh(token);
    es.addEventListener("ticket.reserved", onAny);
    es.addEventListener("ticket.confirmed", onAny);
    es.addEventListener("ticket.released", onAny);
    return () => es.close();
  }, [token, locale, refresh]);

  async function handleLogin(id: string, loc: Locale) {
    try {
      const r = await api.login(id, loc);
      setToken(r.token);
      setLocale(r.locale);
      await refresh(r.token);
    } catch (e: unknown) { setError((e as Error).message); }
  }

  async function handleReserve(id: string) {
    if (!token) return;
    try {
      const res = await api.reserve(token, id);
      const ticket = tickets.find((t) => t.id === id)!;
      setHeld({ ticket, expires_at: res.expires_at });
      await refresh(token);
    } catch (e: unknown) { setError((e as Error).message); }
  }

  async function handleConfirm() {
    if (!token || !held) return;
    try {
      await api.confirm(token, held.ticket.id);
      setHeld(null);
      await refresh(token);
    } catch (e: unknown) { setError((e as Error).message); }
  }

  if (!token) return (
    <div style={{ padding: 24 }}>
      <Login onLogin={handleLogin} />
      {error && <p style={{ color: "#c00" }}>{error}</p>}
    </div>
  );

  return (
    <div style={{ padding: 24, display: "grid", gap: 16, maxWidth: 640 }}>
      <h1>Content Review Queue — {locale}</h1>
      {error && <p style={{ color: "#c00" }}>{error}</p>}
      {held && (
        <HeldTicket
          ticket={held.ticket}
          expires_at={held.expires_at}
          onConfirm={handleConfirm}
        />
      )}
      <h2>Available</h2>
      <TicketList tickets={tickets} onReserve={handleReserve} />
    </div>
  );
}
