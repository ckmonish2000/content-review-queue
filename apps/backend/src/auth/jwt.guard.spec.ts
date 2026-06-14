import { JwtService } from "@nestjs/jwt";
import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { JwtGuard } from "./jwt.guard";

function ctxWith(authHeader?: string): ExecutionContext {
  const req: any = { headers: authHeader ? { authorization: authHeader } : {} };
  return { switchToHttp: () => ({ getRequest: () => req }) } as any;
}

describe("JwtGuard", () => {
  const jwt = new JwtService({ secret: "test" });
  const guard = new JwtGuard(jwt);

  it("attaches reviewer from a valid token", () => {
    const token = jwt.sign({ sub: "id1", reviewer_id: "rev_west_01", locale: "west_coast" });
    const ctx = ctxWith(`Bearer ${token}`);
    expect(guard.canActivate(ctx)).toBe(true);
    const req = ctx.switchToHttp().getRequest() as any;
    expect(req.reviewer).toEqual({ id: "id1", reviewerId: "rev_west_01", locale: "west_coast" });
  });

  it("rejects a missing token", () => {
    expect(() => guard.canActivate(ctxWith())).toThrow(UnauthorizedException);
  });
});
