import { Inject, Injectable } from "@nestjs/common";
import type { Locale, TicketDto } from "@crq/shared";
import { TicketsRepository } from "@crq/db";
import { REDIS } from "../redis/redis.module";
import { CLOCK, Clock } from "@crq/common";
import Redis from "ioredis";

@Injectable()
export class TicketsService {
  constructor(
    private tickets: TicketsRepository,
    @Inject(REDIS) private redis: Redis,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  async available(locale: Locale): Promise<TicketDto[]> {
    const cacheKey = `available:${locale}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);
    const dto = await this.tickets.findAvailable(locale, this.clock.now());
    await this.redis.set(cacheKey, JSON.stringify(dto), "EX", 5);
    return dto;
  }
}
