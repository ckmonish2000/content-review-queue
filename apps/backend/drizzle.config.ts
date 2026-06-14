import type { Config } from "drizzle-kit";

export default {
  schema: "../../packages/db/src/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://crq:crq@localhost:5432/crq" },
} satisfies Config;
