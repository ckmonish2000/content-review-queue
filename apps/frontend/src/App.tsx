import React, { useEffect, useState, useCallback } from "react";
import type { Locale, TicketDto, ReservationWithTicketDto } from "@crq/shared";
import { api } from "./api";
import { loadSession, saveSession, clearSession } from "./session";
import { Login } from "./components/Login";
import { TicketList } from "./components/TicketList";
import { ReservedList } from "./components/ReservedList";
import { ConfirmedList } from "./components/ConfirmedList";

type Tab = "reserved" | "confirmed" | "available";

export function App() {
  const existing = loadSession();
  const [token, setToken] = useState<string | null>(existing?.token ?? null);
  const [locale, setLocale] = useState<Locale | null>(existing?.locale ?? null);
  const [tab, setTab] = useState<Tab>("reserved");
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [held, setHeld] = useState<ReservationWithTicketDto[]>([]);
  const [confirmed, setConfirmed] = useState<ReservationWithTicketDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (t: string) => {
    try {
      const [avail, heldList, confirmedList] = await Promise.all([
        api.available(t),
        api.heldReservations(t),
        api.confirmedReservations(t),
      ]);
      setTickets(avail);
      setHeld(heldList);
      setConfirmed(confirmedList);
      setError(null);
    } catch (e: unknown) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (token) refresh(token);
  }, [token, refresh]);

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
    } catch (e: unknown) {
      setError((e as Error).message);
    }
  }

  async function handleReserve(id: string) {
    if (!token) return;
    try {
      await api.reserve(token, id);
      await refresh(token);
      setTab("reserved");
    } catch (e: unknown) {
      setError((e as Error).message);
    }
  }

  async function handleConfirm(ticketId: string) {
    if (!token) return;
    try {
      await api.confirm(token, ticketId);
      await refresh(token);
      setTab("confirmed");
    } catch (e: unknown) {
      setError((e as Error).message);
    }
  }

  function handleLogout() {
    clearSession();
    setToken(null);
    setLocale(null);
    setTickets([]);
    setHeld([]);
    setConfirmed([]);
    setTab("reserved");
  }

  if (!token)
    return (
      <>
        <Login onLogin={handleLogin} />
        {error && (
          <div className="container">
            <div className="error">{error}</div>
          </div>
        )}
      </>
    );

  return (
    <>
      <header className="appbar">
        <h1>Content Review Queue</h1>
        <div className="row" style={{ gap: 10 }}>
          <span className="badge">{locale?.replace("_", " ")}</span>
          <button className="btn ghost" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>
      <main className="container">
        {error && <div className="error">{error}</div>}
        <div className="tabs">
          <button
            className={`tab${tab === "reserved" ? " active" : ""}`}
            onClick={() => setTab("reserved")}
          >
            Reserved <span className="count">{held.length}</span>
          </button>
          <button
            className={`tab${tab === "confirmed" ? " active" : ""}`}
            onClick={() => setTab("confirmed")}
          >
            Confirmed <span className="count">{confirmed.length}</span>
          </button>
          <button
            className={`tab${tab === "available" ? " active" : ""}`}
            onClick={() => setTab("available")}
          >
            Available <span className="count">{tickets.length}</span>
          </button>
        </div>
        {tab === "reserved" && <ReservedList reservations={held} onConfirm={handleConfirm} />}
        {tab === "confirmed" && <ConfirmedList reservations={confirmed} />}
        {tab === "available" && <TicketList tickets={tickets} onReserve={handleReserve} />}
      </main>
    </>
  );
}
