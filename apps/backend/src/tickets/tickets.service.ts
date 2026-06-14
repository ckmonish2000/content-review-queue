import { Inject, Injectable } from "@nestjs/common";
import type { Locale, TicketDto } from "@crq/shared";
import { TicketsRepository } from "@crq/db";
import { CacheService } from "@crq/redis";
import { CLOCK, Clock } from "@crq/common";

@Injectable()
export class TicketsService {
  constructor(
    private tickets: TicketsRepository,
    private cache: CacheService,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  async available(locale: Locale): Promise<TicketDto[]> {
    const cached = await this.cache.getAvailable(locale);
    if (cached) return cached;
    const dto = await this.tickets.findAvailable(locale, this.clock.now());
    await this.cache.setAvailable(locale, dto);
    return dto;
  }
}
