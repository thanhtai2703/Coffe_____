import { Injectable } from "@nestjs/common";

/**
 * Injectable clock so time-dependent logic (reservation TTL, coupon windows)
 * is testable without waiting. Tests provide a fake that can advance.
 */
export abstract class Clock {
  abstract now(): Date;
}

@Injectable()
export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}

/** Test/worker clock that can be set and advanced. Not injected in production. */
export class FakeClock extends Clock {
  constructor(private t: Date) {
    super();
  }
  now(): Date {
    return this.t;
  }
  setTo(t: Date): void {
    this.t = t;
  }
  advance(ms: number): void {
    this.t = new Date(this.t.getTime() + ms);
  }
}
