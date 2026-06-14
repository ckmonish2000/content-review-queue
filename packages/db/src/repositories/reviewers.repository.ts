import { sql } from "drizzle-orm";
import type { Locale } from "@crq/shared";
import type { Db, Executor } from "../client";
import { reviewers } from "../schema";

export class ReviewersRepository {
  constructor(private db: Db) {}

  /** Upsert by reviewer_id; returns the row. */
  async upsert(reviewerId: string, locale: Locale, exec: Executor = this.db) {
    const [row] = await exec
      .insert(reviewers)
      .values({ reviewerId, locale })
      .onConflictDoUpdate({ target: reviewers.reviewerId, set: { locale } })
      .returning();
    return row;
  }

  async count(exec: Executor = this.db): Promise<number> {
    const [{ c }] = await exec.select({ c: sql<number>`count(*)::int` }).from(reviewers);
    return Number(c);
  }
}
