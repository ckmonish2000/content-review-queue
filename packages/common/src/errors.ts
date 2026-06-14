import { HttpException, HttpStatus } from "@nestjs/common";

export class ReserveConflict extends HttpException {
  constructor() {
    super({ code: "RESERVE_CONFLICT", message: "Ticket already held" }, HttpStatus.CONFLICT);
  }
}
export class LeaseExpired extends HttpException {
  constructor() {
    super({ code: "LEASE_EXPIRED", message: "Reservation lease has expired" }, HttpStatus.GONE);
  }
}
export class WrongLocale extends HttpException {
  constructor() {
    super({ code: "WRONG_LOCALE", message: "Ticket is not in your locale" }, HttpStatus.FORBIDDEN);
  }
}
export class TicketNotAvailable extends HttpException {
  constructor() {
    super(
      { code: "TICKET_NOT_AVAILABLE", message: "Ticket is not available" },
      HttpStatus.NOT_FOUND,
    );
  }
}
