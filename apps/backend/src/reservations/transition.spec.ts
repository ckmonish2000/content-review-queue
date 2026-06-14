import { ReservationsService } from "./reservations.service";

describe("transition()", () => {
  it("updates reservation status and appends a matching log row via repos", async () => {
    const updateCalls: any[] = [];
    const logCalls: any[] = [];
    const reservationsRepo: any = {
      updateStatus: (id: string, to: string, _at: Date, _exec: any) => {
        updateCalls.push({ id, to });
        return Promise.resolve();
      },
    };
    const logsRepo: any = {
      append: (a: any) => {
        logCalls.push(a);
        return Promise.resolve();
      },
    };
    const svc = new ReservationsService(
      null as any,
      reservationsRepo,
      logsRepo,
      null as any,
      null as any,
      null as any,
      null as any,
      { now: () => new Date("2026-06-14T00:00:00Z") } as any,
    );
    await svc.transition({} as any, {
      reservationId: "res1",
      ticketId: "t1",
      reviewerId: "r1",
      from: "held",
      to: "confirmed",
      reason: "confirm",
    });
    expect(updateCalls[0]).toMatchObject({ id: "res1", to: "confirmed" });
    expect(logCalls[0]).toMatchObject({
      reservationId: "res1",
      fromStatus: "held",
      toStatus: "confirmed",
      reason: "confirm",
    });
  });
});
