import { Inject, Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { Db, seed } from "@crq/db";
import { DB } from "../database/database.module";

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger("Seed");
  constructor(@Inject(DB) private db: Db) {}

  async onApplicationBootstrap() {
    const result = await seed(this.db, {
      ticketsPerLocale: Number(process.env.SEED_TICKETS_PER_LOCALE ?? 8),
      reviewersPerLocale: Number(process.env.SEED_REVIEWERS_PER_LOCALE ?? 2),
    });
    this.log.log(`seed complete: ${result.tickets} tickets, ${result.reviewers} reviewers`);
  }
}
