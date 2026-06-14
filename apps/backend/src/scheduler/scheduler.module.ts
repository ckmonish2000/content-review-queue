import { Module } from "@nestjs/common";
import { SweeperService } from "./sweeper.service";
import { ReservationsModule } from "../reservations/reservations.module";
import { EventsModule } from "../events/events.module";
import { CLOCK, SystemClock } from "../config/clock";

@Module({
  imports: [ReservationsModule, EventsModule],
  providers: [SweeperService, { provide: CLOCK, useClass: SystemClock }],
})
export class SchedulerModule {}
