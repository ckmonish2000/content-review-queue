import { Inject, Injectable } from "@nestjs/common";
import { LOCALES, MetricsDto, Locale } from "@crq/shared";
import { TicketsRepository, ReservationsRepository } from "@crq/db";
import { CLOCK, Clock } from "@crq/common";

@Injectable()
export class MetricsService {
  constructor(
    private tickets: TicketsRepository,
    private reservations: ReservationsRepository,
    @Inject(CLOCK) private clock: Clock,
  ) {}

  async metrics(): Promise<MetricsDto> {
    const active_tickets = await this.tickets.countActive();
    const held = await this.reservations.countByStatus("held");
    const confirmed = await this.reservations.countByStatus("confirmed");
    const released = await this.reservations.countByStatus("released");
    const now = this.clock.now();
    const available_by_locale = {} as Record<Locale, number>;
    for (const l of LOCALES) available_by_locale[l] = await this.tickets.countAvailable(l, now);
    return { active_tickets, held, confirmed, released, available_by_locale };
  }
}
