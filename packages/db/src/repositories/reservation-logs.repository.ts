import type { ReservationStatus } from "@crq/shared";
import type { Db, Executor } from "../client";
import { reservationLogs } from "../schema";

type Reason = "reserve" | "confirm" | "expired_sweep";

export class ReservationLogsRepository {
  constructor(private db: Db) {}

  async append(
    args: {
      reservationId: string;
      ticketId: string;
      reviewerId: string;
      fromStatus: ReservationStatus | null;
      toStatus: ReservationStatus;
      reason: Reason;
    },
    exec: Executor = this.db,
  ) {
    await exec.insert(reservationLogs).values(args);
  }
}
