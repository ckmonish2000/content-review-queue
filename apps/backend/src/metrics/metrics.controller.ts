import { Controller, Get } from "@nestjs/common";
import { MetricsService } from "./metrics.service";
import { success } from "../common/api-envelope";

@Controller("metrics")
export class MetricsController {
  constructor(private metrics: MetricsService) {}
  @Get()
  async get() { return success(await this.metrics.metrics()); }
}
