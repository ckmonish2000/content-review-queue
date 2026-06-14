import { LOCALES, type Locale } from "@crq/shared";
import type { Db } from "./client";
import { ReviewersRepository } from "./repositories/reviewers.repository";
import { TicketsRepository } from "./repositories/tickets.repository";

export interface SeedOptions {
  ticketsPerLocale: number;
  reviewersPerLocale: number;
}
export interface SeedResult {
  tickets: number;
  reviewers: number;
}

export async function seed(db: Db, opts: SeedOptions): Promise<SeedResult> {
  const ticketsRepo = new TicketsRepository(db);
  const reviewersRepo = new ReviewersRepository(db);
  const result: SeedResult = { tickets: 0, reviewers: 0 };

  if ((await ticketsRepo.count()) === 0) {
    const rows: { locale: Locale; title: string; body: string }[] = [];
    for (const locale of LOCALES) {
      for (let i = 1; i <= opts.ticketsPerLocale; i++) {
        rows.push({
          locale,
          title: `${locale} review #${i}`,
          body: `Content body for ${locale} ticket ${i}.`,
        });
      }
    }
    await ticketsRepo.insertMany(rows);
    result.tickets = rows.length;
  }

  if ((await reviewersRepo.count()) === 0) {
    for (const locale of LOCALES) {
      for (let i = 1; i <= opts.reviewersPerLocale; i++) {
        await reviewersRepo.upsert(`rev_${locale}_${i}`, locale);
        result.reviewers++;
      }
    }
  }

  return result;
}
