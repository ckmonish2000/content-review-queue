import { Module } from "@nestjs/common";
import { TicketsService } from "./tickets.service";
import { TicketsController } from "./tickets.controller";
import { ReservationsModule } from "../reservations/reservations.module";
import { AuthModule } from "../auth/auth.module";
import { CLOCK, SystemClock } from "../config/clock";

@Module({
  imports: [ReservationsModule, AuthModule],
  providers: [TicketsService, { provide: CLOCK, useClass: SystemClock }],
  controllers: [TicketsController],
})
export class TicketsModule {}
