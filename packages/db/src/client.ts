import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate as drizzleMigrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
// Executor = base Db or an open transaction; typed as any to bridge drizzle's tx generics
export type Executor = any;

export function createDb(connectionString: string | undefined): { db: Db; pool: Pool } {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

export async function runMigrations(
  connectionString: string | undefined,
  migrationsFolder: string,
): Promise<void> {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool);
  await drizzleMigrate(db, { migrationsFolder });
  await pool.end();
}
