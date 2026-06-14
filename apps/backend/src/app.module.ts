import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { DatabaseModule } from "./database/database.module";
import { RedisModule } from "./redis/redis.module";

@Module({ imports: [ScheduleModule.forRoot(), DatabaseModule, RedisModule] })
export class AppModule {}
