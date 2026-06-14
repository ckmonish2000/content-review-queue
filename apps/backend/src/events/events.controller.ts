import { Controller, MessageEvent, Query, Sse, BadRequestException } from "@nestjs/common";
import { Observable } from "rxjs";
import { isLocale } from "@crq/shared";
import { EventsService } from "./events.service";

@Controller("events")
export class EventsController {
  constructor(private events: EventsService) {}
  @Sse()
  stream(@Query("locale") locale: string): Observable<MessageEvent> {
    if (!isLocale(locale))
      throw new BadRequestException({ code: "BAD_LOCALE", message: "valid locale required" });
    return this.events.streamFor(locale);
  }
}
