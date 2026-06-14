import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { DatabaseModule } from "./database/database.module";
import { RedisModule } from "./redis/redis.module";
import { AuthModule } from "./auth/auth.module";
import { EventsModule } from "./events/events.module";
import { ReservationsModule } from "./reservations/reservations.module";
import { TicketsModule } from "./tickets/tickets.module";
import { MetricsModule } from "./metrics/metrics.module";
import { SchedulerModule } from "./scheduler/scheduler.module";
import { SeedModule } from "./seed/seed.module";
import { loadConfig, validateConfig } from "./config/configuration";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [() => ({ app: validateConfig(loadConfig()) })],
    }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    RedisModule,
    AuthModule,
    EventsModule,
    ReservationsModule,
    TicketsModule,
    MetricsModule,
    SchedulerModule,
    SeedModule,
  ],
})
export class AppModule {}
