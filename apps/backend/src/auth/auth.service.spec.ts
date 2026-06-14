import { Test } from "@nestjs/testing";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { DB } from "../database/database.module";

const fakeDb = {
  _row: { id: "rev-uuid", reviewerId: "rev_west_01", locale: "west_coast" },
  insert() { return this; },
  values() { return this; },
  onConflictDoUpdate() { return this; },
  returning() { return Promise.resolve([this._row]); },
};

describe("AuthService", () => {
  let service: AuthService; let jwt: JwtService;
  beforeEach(async () => {
    const mod = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: "test" })],
      providers: [AuthService, { provide: DB, useValue: fakeDb }],
    }).compile();
    service = mod.get(AuthService); jwt = mod.get(JwtService);
  });

  it("issues a token carrying reviewer id and locale", async () => {
    const res = await service.login({ reviewer_id: "rev_west_01", locale: "west_coast" });
    expect(res.locale).toBe("west_coast");
    const payload = jwt.verify(res.token);
    expect(payload.sub).toBe("rev-uuid");
    expect(payload.locale).toBe("west_coast");
  });

  it("rejects an invalid locale", async () => {
    await expect(service.login({ reviewer_id: "x", locale: "mars" as any }))
      .rejects.toThrow();
  });
});
