import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "@crq/common";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import type { AppConfig } from "./config/configuration";

async function runMigrations() {
  // runMigrations runs before the Nest app exists, so it reads process.env directly.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}

async function bootstrap() {
  await runMigrations();
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  app.useGlobalFilters(new AllExceptionsFilter());
  const config = app.get(ConfigService);
  const cfg = config.get<AppConfig>("app")!;
  await app.listen(cfg.port);
}
bootstrap();
