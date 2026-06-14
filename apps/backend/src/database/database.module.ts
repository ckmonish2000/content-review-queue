import { Global, Module } from "@nestjs/common";
import {
  createDb,
  Db,
  ReviewersRepository,
  TicketsRepository,
  ReservationsRepository,
  ReservationLogsRepository,
} from "@crq/db";

export const DB = Symbol("DB");

@Global()
@Module({
  providers: [
    { provide: DB, useFactory: (): Db => createDb(process.env.DATABASE_URL).db },
    {
      provide: ReviewersRepository,
      useFactory: (db: Db) => new ReviewersRepository(db),
      inject: [DB],
    },
    { provide: TicketsRepository, useFactory: (db: Db) => new TicketsRepository(db), inject: [DB] },
    {
      provide: ReservationsRepository,
      useFactory: (db: Db) => new ReservationsRepository(db),
      inject: [DB],
    },
    {
      provide: ReservationLogsRepository,
      useFactory: (db: Db) => new ReservationLogsRepository(db),
      inject: [DB],
    },
  ],
  exports: [
    DB,
    ReviewersRepository,
    TicketsRepository,
    ReservationsRepository,
    ReservationLogsRepository,
  ],
})
export class DatabaseModule {}
