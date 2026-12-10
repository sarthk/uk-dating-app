import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { VendorSecret } from './vendor-secret.js';

export const VENDOR_SECRET_HEADER = 'x-verification-secret';

// Lets only the face-check vendor through. Runs before the body is read, so a caller without the
// secret learns nothing about what the endpoint accepts.
@Injectable()
export class VendorSecretGuard implements CanActivate {
  constructor(@Inject(VendorSecret) private readonly secret: VendorSecret) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.secret.matches(request.headers[VENDOR_SECRET_HEADER])) {
      throw new UnauthorizedException('Unauthorised.');
    }
    return true;
  }
}
