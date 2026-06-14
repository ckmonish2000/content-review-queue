import type { Redis } from "ioredis";
import type { Locale, TicketDto } from "@crq/shared";

const AVAILABLE_TTL_SECONDS = 5;
const RATE_LIMIT_WINDOW_SECONDS = 60;

export class CacheService {
  constructor(private redis: Redis) {}

  private availableKey(locale: Locale) {
    return `available:${locale}`;
  }

  /** Cached available-ticket list for a locale, or null on miss. */
  async getAvailable(locale: Locale): Promise<TicketDto[] | null> {
    const cached = await this.redis.get(this.availableKey(locale));
    return cached ? (JSON.parse(cached) as TicketDto[]) : null;
  }

  /** Cache the available-ticket list for a locale (short TTL). */
  async setAvailable(locale: Locale, tickets: TicketDto[]): Promise<void> {
    await this.redis.set(
      this.availableKey(locale),
      JSON.stringify(tickets),
      "EX",
      AVAILABLE_TTL_SECONDS,
    );
  }

  /** Invalidate one locale's cached available list (after reserve/confirm/release). */
  async invalidateLocale(locale: Locale): Promise<void> {
    await this.redis.del(this.availableKey(locale));
  }

  /** Invalidate several locales at once. */
  async invalidateLocales(locales: Iterable<Locale>): Promise<void> {
    for (const locale of locales) await this.invalidateLocale(locale);
  }

  /**
   * Fixed-window rate limit. Returns true if the action is ALLOWED, false if the
   * caller has exceeded `limit` actions in the current 60s window.
   */
  async rateLimitAllow(bucket: string, limit: number): Promise<boolean> {
    const key = `ratelimit:${bucket}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, RATE_LIMIT_WINDOW_SECONDS);
    return n <= limit;
  }
}
