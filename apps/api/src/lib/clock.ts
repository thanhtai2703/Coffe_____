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
