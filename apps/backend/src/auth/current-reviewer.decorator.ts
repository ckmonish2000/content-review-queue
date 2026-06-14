import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { Locale } from "@crq/shared";

export interface ReviewerContext {
  id: string;
  reviewerId: string;
  locale: Locale;
}

export const CurrentReviewer = createParamDecorator(
  (_data, ctx: ExecutionContext): ReviewerContext => ctx.switchToHttp().getRequest().reviewer,
);
