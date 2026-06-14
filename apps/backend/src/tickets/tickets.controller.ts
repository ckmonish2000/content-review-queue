import { Controller, Get, Param, Post, UseGuards, HttpException, HttpStatus } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtGuard } from "../auth/jwt.guard";
import { CurrentReviewer, ReviewerContext } from "../auth/current-reviewer.decorator";
import { TicketsService } from "./tickets.service";
import { ReservationsService } from "../reservations/reservations.service";
import { success } from "@crq/common";
import { CacheService } from "@crq/redis";
import type { AppConfig } from "../config/configuration";

@Controller("tickets")
@UseGuards(JwtGuard)
export class TicketsController {
  constructor(
    private tickets: TicketsService,
    private reservations: ReservationsService,
    private cache: CacheService,
    private config: ConfigService,
  ) {}

  @Get("available")
  async available(@CurrentReviewer() r: ReviewerContext) {
    return success(await this.tickets.available(r.locale));
  }

  @Post(":id/reserve")
  async reserve(@Param("id") id: string, @CurrentReviewer() r: ReviewerContext) {
    const limit = this.config.get<AppConfig>("app")!.rateLimitReservePerMin;
    const allowed = await this.cache.rateLimitAllow(r.reviewerId, limit);
    if (!allowed)
      throw new HttpException(
        { code: "RATE_LIMITED", message: "Too many requests" },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    return success(await this.reservations.reserve(id, { id: r.id, locale: r.locale }));
  }

  @Post(":id/confirm")
  async confirm(@Param("id") id: string, @CurrentReviewer() r: ReviewerContext) {
    await this.reservations.confirm(id, { id: r.id, locale: r.locale });
    return success({ confirmed: true });
  }
}
