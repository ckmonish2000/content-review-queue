import { runMigrations } from "@crq/db";

runMigrations(process.env.DATABASE_URL, "./drizzle")
  .then(() => {
    console.log("migrations applied");
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
