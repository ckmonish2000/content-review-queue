import { Injectable, MessageEvent } from "@nestjs/common";
import { Observable, Subject } from "rxjs";
import type { Locale, SseEvent } from "@crq/shared";

@Injectable()
export class EventsService {
  private streams = new Map<Locale, Subject<MessageEvent>>();

  private getOrCreate(locale: Locale): Subject<MessageEvent> {
    let s = this.streams.get(locale);
    if (!s) {
      s = new Subject<MessageEvent>();
      this.streams.set(locale, s);
    }
    return s;
  }

  streamFor(locale: Locale): Observable<MessageEvent> {
    return this.getOrCreate(locale).asObservable();
  }

  emit(event: SseEvent): void {
    this.getOrCreate(event.locale).next({ type: event.type, data: event } as MessageEvent);
  }
}
