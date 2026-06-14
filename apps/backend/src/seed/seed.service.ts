import { Inject, Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Db, seed } from "@crq/db";
import { DB } from "../database/database.module";
import type { AppConfig } from "../config/configuration";

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger("Seed");
  constructor(
    @Inject(DB) private db: Db,
    private config: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    const cfg = this.config.get<AppConfig>("app")!;
    const result = await seed(this.db, {
      ticketsPerLocale: cfg.seedTicketsPerLocale,
      reviewersPerLocale: cfg.seedReviewersPerLocale,
    });
    this.log.log(`seed complete: ${result.tickets} tickets, ${result.reviewers} reviewers`);
  }
}
