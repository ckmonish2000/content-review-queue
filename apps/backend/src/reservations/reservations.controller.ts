import { BadRequestException, Controller, Get, Query, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../auth/jwt.guard";
import { CurrentReviewer, ReviewerContext } from "../auth/current-reviewer.decorator";
import { ReservationsService } from "./reservations.service";
import { success } from "@crq/common";

@Controller("reservations")
@UseGuards(JwtGuard)
export class ReservationsController {
  constructor(private reservations: ReservationsService) {}

  @Get()
  async mine(@CurrentReviewer() r: ReviewerContext, @Query("status") status?: string) {
    const which = status ?? "held";
    if (which !== "held" && which !== "confirmed") {
      throw new BadRequestException({
        code: "BAD_STATUS",
        message: "status must be 'held' or 'confirmed'",
      });
    }
    const data =
      which === "confirmed"
        ? await this.reservations.listConfirmedForReviewer(r.id)
        : await this.reservations.listHeldForReviewer(r.id);
    return success(data);
  }
}
