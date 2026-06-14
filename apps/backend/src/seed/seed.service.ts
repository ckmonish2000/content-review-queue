import { Inject, Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { LOCALES } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { tickets } from "../database/schema";

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger("Seed");
  constructor(@Inject(DB) private db: Db) {}

  async onApplicationBootstrap() {
    const [{ c }] = await this.db.select({ c: sql<number>`count(*)::int` }).from(tickets);
    if (Number(c) > 0) { this.log.log("tickets exist; skipping seed"); return; }
    const perLocale = Number(process.env.SEED_TICKETS_PER_LOCALE ?? 8);
    const rows = [];
    for (const locale of LOCALES) {
      for (let i = 1; i <= perLocale; i++) {
        rows.push({ locale, title: `${locale} review #${i}`, body: `Content body for ${locale} ticket ${i}.` });
      }
    }
    await this.db.insert(tickets).values(rows);
    this.log.log(`seeded ${rows.length} tickets`);
  }
}
