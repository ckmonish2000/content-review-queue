import { Module } from "@nestjs/common";
import { ReservationsService } from "./reservations.service";
import { ReservationsController } from "./reservations.controller";
import { EventsModule } from "../events/events.module";
import { AuthModule } from "../auth/auth.module";
import { CLOCK, SystemClock } from "@crq/common";

@Module({
  imports: [EventsModule, AuthModule],
  providers: [ReservationsService, { provide: CLOCK, useClass: SystemClock }],
  controllers: [ReservationsController],
  exports: [ReservationsService],
})
export class ReservationsModule {}
