import { SweeperService } from "./sweeper.service";

describe("SweeperService", () => {
  it("transitions each expired held reservation to released and emits", async () => {
    const expired = [{ id: "res1", ticketId: "t1", reviewerId: "r1", locale: "west_coast" }];
    const tx: any = {};
    const db: any = { transaction: async (cb: any) => cb(tx) };
    const reservationsRepo: any = { findExpiredHeld: async () => expired };
    const transitions: any[] = [];
    const reservations: any = { transition: async (_tx: any, a: any) => transitions.push(a) };
    const emitted: any[] = [];
    const events: any = { emit: (e: any) => emitted.push(e) };
    const cache: any = { invalidateLocales: async () => {} };
    const clock: any = { now: () => new Date("2026-06-14T00:00:00Z") };

    const svc = new SweeperService(db, reservationsRepo, reservations, events, cache, clock);
    await svc.sweep();

    expect(transitions[0]).toMatchObject({
      reservationId: "res1",
      to: "released",
      reason: "expired_sweep",
    });
    expect(emitted[0]).toMatchObject({ type: "ticket.released", ticket_id: "t1" });
  });
});
