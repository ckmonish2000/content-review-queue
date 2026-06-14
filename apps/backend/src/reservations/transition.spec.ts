import { ReservationsService } from "./reservations.service";

describe("transition()", () => {
  it("updates reservation status and writes a matching log row", async () => {
    const updates: any[] = []; const logs: any[] = [];
    const tx: any = {
      update: () => ({ set: (s: any) => ({ where: () => ({ returning: () => { updates.push(s); return Promise.resolve([{ id: "res1", ticketId: "t1", reviewerId: "r1", status: s.status }]); } }) }) }),
      insert: () => ({ values: (v: any) => { logs.push(v); return Promise.resolve(); } }),
    };
    const svc = new ReservationsService(null as any, null as any, null as any);
    await svc.transition(tx, { reservationId: "res1", ticketId: "t1", reviewerId: "r1", from: "held", to: "confirmed", reason: "confirm" });
    expect(updates[0].status).toBe("confirmed");
    expect(logs[0]).toMatchObject({ reservationId: "res1", fromStatus: "held", toStatus: "confirmed", reason: "confirm" });
  });
});
