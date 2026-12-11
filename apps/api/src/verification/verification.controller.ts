import {
  Controller,
  ConflictException,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { StartVerificationResponse } from '@uk-dating-app/shared';
import type { Response } from 'express';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { VerificationService } from './verification.service.js';

@Controller('verification')
@UseGuards(MemberAuthGuard)
export class VerificationController {
  constructor(@Inject(VerificationService) private readonly verification: VerificationService) {}

  // Starts a face check for the signed-in member. The id comes from the token, never the body.
  @Post('session')
  @HttpCode(201)
  async startSession(
    @CurrentUser() member: CurrentMember,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StartVerificationResponse> {
    let result;
    try {
      result = await this.verification.startSession(member.userId);
    } catch {
      // Fixed message: the underlying error is dropped so vendor details cannot reach the client.
      throw new ServiceUnavailableException(
        'We could not start your face check just now. Please try again shortly.',
      );
    }
    switch (result.outcome) {
      case 'started':
        return { sessionUrl: result.sessionUrl, expiresInSeconds: result.expiresInSeconds };
      case 'already_verified':
        throw new ConflictException('You have already passed your face check.');
      case 'consent_required':
        throw new ForbiddenException(
          'We need your permission for a face check first. Please review your choices.',
        );
      case 'rate_limited':
        response.setHeader('Retry-After', String(result.retryAfterSeconds));
        throw new HttpException(
          'You have started too many face checks. Please wait a while and try again.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      case 'no_such_member':
        throw new UnauthorizedException('Please sign in again.');
    }
  }
}
