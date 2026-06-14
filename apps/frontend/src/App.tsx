import React, { useEffect, useState, useCallback } from "react";
import type { Locale, TicketDto, ReservationWithTicketDto } from "@crq/shared";
import { api } from "./api";
import { loadSession, saveSession, clearSession } from "./session";
import { Login } from "./components/Login";
import { TicketList } from "./components/TicketList";
import { ReservedList } from "./components/ReservedList";

export function App() {
  const existing = loadSession();
  const [token, setToken] = useState<string | null>(existing?.token ?? null);
  const [locale, setLocale] = useState<Locale | null>(existing?.locale ?? null);
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [reservations, setReservations] = useState<ReservationWithTicketDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (t: string) => {
    try {
      const [avail, mine] = await Promise.all([api.available(t), api.myReservations(t)]);
      setTickets(avail);
      setReservations(mine);
      setError(null);
    } catch (e: unknown) {
      // an expired/invalid token will fail here; surface it and drop the session
      setError((e as Error).message);
    }
  }, []);

  // Rehydrate: if we restored a session from cookie, load data immediately.
  useEffect(() => {
    if (token) refresh(token);
  }, [token, refresh]);

  // Live updates: any change in our locale re-pulls both lists (REST = source of truth).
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
      saveSession({ token: r.token, locale: r.locale, reviewerId: r.reviewer_id });
      setToken(r.token);
      setLocale(r.locale);
    } catch (e: unknown) { setError((e as Error).message); }
  }

  async function handleReserve(id: string) {
    if (!token) return;
    try { await api.reserve(token, id); await refresh(token); }
    catch (e: unknown) { setError((e as Error).message); }
  }

  async function handleConfirm(ticketId: string) {
    if (!token) return;
    try { await api.confirm(token, ticketId); await refresh(token); }
    catch (e: unknown) { setError((e as Error).message); }
  }

  function handleLogout() {
    clearSession();
    setToken(null);
    setLocale(null);
    setTickets([]);
    setReservations([]);
  }

  if (!token) return (
    <>
      <Login onLogin={handleLogin} />
      {error && <div className="container"><div className="error">{error}</div></div>}
    </>
  );

  return (
    <>
      <header className="appbar">
        <h1>Content Review Queue</h1>
        <div className="row" style={{ gap: 10 }}>
          <span className="badge">{locale?.replace("_", " ")}</span>
          <button className="btn ghost" onClick={handleLogout}>Log out</button>
        </div>
      </header>
      <main className="container">
        {error && <div className="error">{error}</div>}
        <section>
          <h2 className="section-title">My Reserved Tickets</h2>
          <ReservedList reservations={reservations} onConfirm={handleConfirm} />
        </section>
        <section>
          <h2 className="section-title">Available Tickets</h2>
          <TicketList tickets={tickets} onReserve={handleReserve} />
        </section>
      </main>
    </>
  );
}
