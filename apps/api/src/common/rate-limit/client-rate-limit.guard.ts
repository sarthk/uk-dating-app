import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isIPv6 } from 'node:net';
import type { Request, Response } from 'express';
import { FixedWindowLimiter } from './fixed-window-limiter.js';

export const CLIENT_RATE_LIMITER = Symbol('CLIENT_RATE_LIMITER');

// One IPv6 host usually controls a whole /64 and can pick a new address inside it for every
// request, so IPv6 clients are counted by their /64 prefix. IPv4 (including ::ffff:-mapped IPv4)
// is counted by the full address.
export function clientKey(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const address = ip.split('%')[0] as string;
  if (!isIPv6(address) || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(address)) return address;
  const hextets = expandIPv6(address);
  return hextets ? `${hextets.slice(0, 4).join(':')}::/64` : address;
}

function expandIPv6(address: string): string[] | undefined {
  const [head = '', tail, extra] = address.toLowerCase().split('::');
  if (extra !== undefined) return undefined;
  const front = head === '' ? [] : head.split(':');
  const back = tail === undefined || tail === '' ? [] : tail.split(':');
  // A trailing dotted IPv4 (e.g. ::ffff:1.2.3.4 variants) takes two hextets.
  const fill = (parts: string[]) =>
    parts.flatMap((part) => (part.includes('.') ? ['0', '0'] : [part]));
  const a = fill(front);
  const b = fill(back);
  const missing = 8 - a.length - b.length;
  if (tail === undefined ? a.length !== 8 : missing < 0) return undefined;
  const all = tail === undefined ? a : [...a, ...Array<string>(missing).fill('0'), ...b];
  return all.map((part) => part.replace(/^0+(?=.)/, ''));
}

// Runs before validation, so malformed requests count too. The address comes from `request.ip`
// only: forwarded-for headers are not read here because a caller can set them to anything.
// Behind a load balancer, the app must be told to trust it (Express "trust proxy") first.
@Injectable()
export class ClientRateLimitGuard implements CanActivate {
  constructor(@Inject(CLIENT_RATE_LIMITER) private readonly limiter: FixedWindowLimiter) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const verdict = this.limiter.hit(clientKey(http.getRequest<Request>().ip));
    if (verdict.allowed) return true;

    http.getResponse<Response>().setHeader('Retry-After', String(verdict.retryAfterSeconds));
    throw new HttpException(
      'Too many requests. Please wait a few minutes and try again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
