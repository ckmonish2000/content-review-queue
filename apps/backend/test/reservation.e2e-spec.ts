import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { makeApp, MutableClock } from "./setup";

async function login(app: INestApplication, reviewer_id: string, locale: string) {
  const res = await request(app.getHttpServer()).post("/auth/login").send({ reviewer_id, locale });
  return res.body.data.token as string;
}
async function firstAvailable(app: INestApplication, token: string) {
  const res = await request(app.getHttpServer())
    .get("/tickets/available")
    .set("Authorization", `Bearer ${token}`);
  return res.body.data[0].id as string;
}

describe("reservation lifecycle (e2e)", () => {
  let app: INestApplication;
  let clock: MutableClock;
  beforeAll(async () => {
    clock = new MutableClock();
    app = await makeApp(clock);
  });
  afterAll(async () => {
    await app.close();
  });

  it("concurrent reserve of the same ticket: exactly one wins (409 for the other)", async () => {
    const a = await login(app, "rev_west_a", "west_coast");
    const b = await login(app, "rev_west_b", "west_coast");
    const ticketId = await firstAvailable(app, a);
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/tickets/${ticketId}/reserve`)
        .set("Authorization", `Bearer ${a}`),
      request(app.getHttpServer())
        .post(`/tickets/${ticketId}/reserve`)
        .set("Authorization", `Bearer ${b}`),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it("a reviewer cannot see or reserve another locale's ticket", async () => {
    const west = await login(app, "rev_west_c", "west_coast");
    const east = await login(app, "rev_east_a", "east_coast");
    const westTicket = await firstAvailable(app, west);
    const res = await request(app.getHttpServer())
      .post(`/tickets/${westTicket}/reserve`)
      .set("Authorization", `Bearer ${east}`);
    expect(res.status).toBe(403);
  });

  it("confirm after lease expiry returns 410, and the ticket re-appears as available", async () => {
    const rev = await login(app, "rev_south_a", "south");
    const ticketId = await firstAvailable(app, rev);
    await request(app.getHttpServer())
      .post(`/tickets/${ticketId}/reserve`)
      .set("Authorization", `Bearer ${rev}`)
      .expect(201);

    clock.current = new Date(clock.current.getTime() + 21 * 60_000);

    const confirm = await request(app.getHttpServer())
      .post(`/tickets/${ticketId}/confirm`)
      .set("Authorization", `Bearer ${rev}`);
    expect(confirm.status).toBe(410);

    const avail = await request(app.getHttpServer())
      .get("/tickets/available")
      .set("Authorization", `Bearer ${rev}`);
    expect(avail.body.data.some((t: any) => t.id === ticketId)).toBe(true);
  });

  it("confirm within the lease succeeds and the ticket leaves the available list", async () => {
    const rev = await login(app, "rev_midwest_a", "midwest");
    const ticketId = await firstAvailable(app, rev);
    await request(app.getHttpServer())
      .post(`/tickets/${ticketId}/reserve`)
      .set("Authorization", `Bearer ${rev}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/tickets/${ticketId}/confirm`)
      .set("Authorization", `Bearer ${rev}`)
      .expect(201);
    const avail = await request(app.getHttpServer())
      .get("/tickets/available")
      .set("Authorization", `Bearer ${rev}`);
    expect(avail.body.data.some((t: any) => t.id === ticketId)).toBe(false);
  });
});
