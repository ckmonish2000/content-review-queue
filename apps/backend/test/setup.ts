import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { AppModule } from "../src/app.module";
import { AllExceptionsFilter, CLOCK } from "@crq/common";

export class MutableClock {
  current = new Date();
  now() {
    return this.current;
  }
}

export async function makeApp(clock: MutableClock): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CLOCK)
    .useValue(clock)
    .compile();
  const app = mod.createNestApplication();
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  return app;
}
