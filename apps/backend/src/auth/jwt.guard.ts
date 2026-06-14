import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private jwt: JwtService) {}
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token)
      throw new UnauthorizedException({ code: "NO_TOKEN", message: "Missing bearer token" });
    try {
      const p = this.jwt.verify(token);
      req.reviewer = { id: p.sub, reviewerId: p.reviewer_id, locale: p.locale };
      return true;
    } catch {
      throw new UnauthorizedException({ code: "BAD_TOKEN", message: "Invalid token" });
    }
  }
}
