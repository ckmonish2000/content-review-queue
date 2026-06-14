export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  leaseMinutes: number;
  sweepIntervalMs: number;
  rateLimitReservePerMin: number;
  seedTicketsPerLocale: number;
  seedReviewersPerLocale: number;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3000),
    databaseUrl: process.env.DATABASE_URL ?? "postgres://crq:crq@localhost:5432/crq",
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
    jwtSecret: process.env.JWT_SECRET ?? "dev-secret-change-me",
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "12h",
    leaseMinutes: Number(process.env.LEASE_MINUTES ?? 20),
    sweepIntervalMs: Number(process.env.SWEEP_INTERVAL_MS ?? 30000),
    rateLimitReservePerMin: Number(process.env.RATE_LIMIT_RESERVE_PER_MIN ?? 30),
    seedTicketsPerLocale: Number(process.env.SEED_TICKETS_PER_LOCALE ?? 8),
    seedReviewersPerLocale: Number(process.env.SEED_REVIEWERS_PER_LOCALE ?? 2),
  };
}

/** Fail fast at boot if required values are missing or numeric values are invalid. */
export function validateConfig(cfg: AppConfig): AppConfig {
  const problems: string[] = [];
  if (!cfg.databaseUrl) problems.push("DATABASE_URL is required");
  if (!cfg.redisUrl) problems.push("REDIS_URL is required");
  if (!cfg.jwtSecret) problems.push("JWT_SECRET is required");
  const positive: [keyof AppConfig, number][] = [
    ["port", cfg.port],
    ["leaseMinutes", cfg.leaseMinutes],
    ["sweepIntervalMs", cfg.sweepIntervalMs],
    ["rateLimitReservePerMin", cfg.rateLimitReservePerMin],
    ["seedTicketsPerLocale", cfg.seedTicketsPerLocale],
    ["seedReviewersPerLocale", cfg.seedReviewersPerLocale],
  ];
  for (const [name, val] of positive) {
    if (!Number.isFinite(val) || val <= 0)
      problems.push(`${String(name)} must be a positive number`);
  }
  if (problems.length) throw new Error("Invalid configuration:\n  - " + problems.join("\n  - "));
  return cfg;
}
