import { Module } from "@nestjs/common";
import { MetricsService } from "./metrics.service";
import { MetricsController } from "./metrics.controller";
import { CLOCK, SystemClock } from "@crq/common";

@Module({
  providers: [MetricsService, { provide: CLOCK, useClass: SystemClock }],
  controllers: [MetricsController],
})
export class MetricsModule {}
