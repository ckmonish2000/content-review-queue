import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { DatabaseModule } from "./database/database.module";
import { RedisModule } from "./redis/redis.module";
import { AuthModule } from "./auth/auth.module";
import { EventsModule } from "./events/events.module";

@Module({ imports: [ScheduleModule.forRoot(), DatabaseModule, RedisModule, AuthModule, EventsModule] })
export class AppModule {}
