import { Global, Module } from "@nestjs/common";
import { createRedis, CacheService, Redis } from "@crq/redis";

export const REDIS = Symbol("REDIS");

@Global()
@Module({
  providers: [
    { provide: REDIS, useFactory: (): Redis => createRedis(process.env.REDIS_URL) },
    {
      provide: CacheService,
      useFactory: (redis: Redis) => new CacheService(redis),
      inject: [REDIS],
    },
  ],
  exports: [REDIS, CacheService],
})
export class RedisModule {}
