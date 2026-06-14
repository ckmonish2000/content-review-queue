import { Controller, Get, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../auth/jwt.guard";
import { CurrentReviewer, ReviewerContext } from "../auth/current-reviewer.decorator";
import { ReservationsService } from "./reservations.service";
import { success } from "@crq/common";

@Controller("reservations")
@UseGuards(JwtGuard)
export class ReservationsController {
  constructor(private reservations: ReservationsService) {}

  @Get()
  async mine(@CurrentReviewer() r: ReviewerContext) {
    return success(await this.reservations.listHeldForReviewer(r.id));
  }
}
