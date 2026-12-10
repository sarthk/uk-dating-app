import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { FixedWindowLimiter } from './fixed-window-limiter.js';

export const CLIENT_RATE_LIMITER = Symbol('CLIENT_RATE_LIMITER');

// Runs before validation, so malformed requests count too. The address comes from `request.ip`
// only: forwarded-for headers are not read here because a caller can set them to anything.
// Behind a load balancer, the app must be told to trust it (Express "trust proxy") first.
@Injectable()
export class ClientRateLimitGuard implements CanActivate {
  constructor(@Inject(CLIENT_RATE_LIMITER) private readonly limiter: FixedWindowLimiter) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const verdict = this.limiter.hit(http.getRequest<Request>().ip ?? 'unknown');
    if (verdict.allowed) return true;

    http.getResponse<Response>().setHeader('Retry-After', String(verdict.retryAfterSeconds));
    throw new HttpException(
      'Too many requests. Please wait a few minutes and try again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
