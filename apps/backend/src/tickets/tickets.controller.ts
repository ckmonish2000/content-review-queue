import { Controller, Get, Param, Post, UseGuards, Inject, HttpException, HttpStatus } from "@nestjs/common";
import { JwtGuard } from "../auth/jwt.guard";
import { CurrentReviewer, ReviewerContext } from "../auth/current-reviewer.decorator";
import { TicketsService } from "./tickets.service";
import { ReservationsService } from "../reservations/reservations.service";
import { success } from "../common/api-envelope";
import { REDIS } from "../redis/redis.module";
import Redis from "ioredis";

@Controller("tickets")
@UseGuards(JwtGuard)
export class TicketsController {
  constructor(
    private tickets: TicketsService,
    private reservations: ReservationsService,
    @Inject(REDIS) private redis: Redis,
  ) {}

  @Get("available")
  async available(@CurrentReviewer() r: ReviewerContext) {
    return success(await this.tickets.available(r.locale));
  }

  @Post(":id/reserve")
  async reserve(@Param("id") id: string, @CurrentReviewer() r: ReviewerContext) {
    await this.rateLimit(r.reviewerId);
    return success(await this.reservations.reserve(id, { id: r.id, locale: r.locale }));
  }

  @Post(":id/confirm")
  async confirm(@Param("id") id: string, @CurrentReviewer() r: ReviewerContext) {
    await this.reservations.confirm(id, { id: r.id, locale: r.locale });
    return success({ confirmed: true });
  }

  private async rateLimit(reviewerId: string) {
    const key = `ratelimit:${reviewerId}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 60);
    const limit = Number(process.env.RATE_LIMIT_RESERVE_PER_MIN ?? 30);
    if (n > limit) throw new HttpException({ code: "RATE_LIMITED", message: "Too many requests" }, HttpStatus.TOO_MANY_REQUESTS);
  }
}
