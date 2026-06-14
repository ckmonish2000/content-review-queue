import { Module } from "@nestjs/common";
import { ReservationsService } from "./reservations.service";
import { EventsModule } from "../events/events.module";
import { CLOCK, SystemClock } from "../config/clock";

@Module({
  imports: [EventsModule],
  providers: [ReservationsService, { provide: CLOCK, useClass: SystemClock }],
  exports: [ReservationsService],
})
export class ReservationsModule {}
