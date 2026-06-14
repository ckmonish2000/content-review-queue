import { firstValueFrom } from "rxjs";
import { EventsService } from "./events.service";

describe("EventsService", () => {
  it("delivers an emitted event only to the matching locale stream", async () => {
    const svc = new EventsService();
    const westPromise = firstValueFrom(svc.streamFor("west_coast"));
    svc.emit({ type: "ticket.reserved", locale: "west_coast", ticket_id: "t1", at: "now" });
    const msg = await westPromise;
    expect(msg.data).toMatchObject({ type: "ticket.reserved", ticket_id: "t1" });
  });

  it("does not deliver across locales", async () => {
    const svc = new EventsService();
    let received = false;
    const sub = svc.streamFor("east_coast").subscribe(() => (received = true));
    svc.emit({ type: "ticket.reserved", locale: "west_coast", ticket_id: "t1", at: "now" });
    await new Promise((r) => setTimeout(r, 10));
    sub.unsubscribe();
    expect(received).toBe(false);
  });
});
