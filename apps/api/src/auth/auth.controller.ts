import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Res,
  UseGuards,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  requestOtpBodySchema,
  signupBodySchema,
  verifyOtpBodySchema,
  type RequestOtpBody,
  type RequestOtpResponse,
  type SignupBody,
  type SignupResponse,
  type VerifyOtpBody,
  type VerifyOtpResponse,
} from '@uk-dating-app/shared';
import type { Response } from 'express';
import { ClientRateLimitGuard } from '../common/rate-limit/client-rate-limit.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MemberLookup } from './member-lookup.js';
import { CurrentSignup, SignupAuthGuard } from './signup-auth.guard.js';
import { SignupService } from './signup.service.js';
import { OTP_TTL_SECONDS, OtpRateLimitedError, OtpService } from './otp.service.js';
import {
  MEMBER_TOKEN_TTL_SECONDS,
  SessionTokens,
  SIGNUP_TOKEN_TTL_SECONDS,
} from './session-tokens.js';

@Controller('auth')
@UseGuards(ClientRateLimitGuard)
export class AuthController {
  constructor(
    @Inject(OtpService) private readonly otp: OtpService,
    @Inject(SessionTokens) private readonly tokens: SessionTokens,
    @Inject(MemberLookup) private readonly members: MemberLookup,
    @Inject(SignupService) private readonly signup: SignupService,
  ) {}

  // Always answers the same way whether or not the number belongs to a member, so it cannot be
  // used to find out who has an account, and the same goes for the "too many requests" answer.
  // The code itself only ever goes out by SMS.
  @Post('otp')
  @HttpCode(202)
  async requestCode(
    @Body(new ZodValidationPipe(requestOtpBodySchema)) body: RequestOtpBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RequestOtpResponse> {
    try {
      await this.otp.requestCode(body.phone);
    } catch (error) {
      if (error instanceof OtpRateLimitedError) {
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
        throw new HttpException(
          'You have asked for too many codes. Please wait a few minutes and try again.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      // Fixed message: the underlying error is deliberately dropped so it cannot carry the number.
      throw new ServiceUnavailableException(
        'We could not send a code just now. Please try again shortly.',
      );
    }
    return { expiresInSeconds: OTP_TTL_SECONDS };
  }

  // A wrong, expired, used or locked-out code all get the same answer. A correct code gives a
  // member token to an existing member, or a short sign-up token to a new number. No member row
  // is created here: that waits until the date of birth is known.
  @Post('verify')
  @HttpCode(200)
  async verifyCode(
    @Body(new ZodValidationPipe(verifyOtpBodySchema)) body: VerifyOtpBody,
  ): Promise<VerifyOtpResponse> {
    const result = await this.otp.verifyCode(body.phone, body.code);
    if (!result.verified) {
      throw new UnauthorizedException('That code is not right or has expired. Please try again.');
    }

    const userId = await this.members.findIdByPhoneHash(result.phoneHash);
    if (userId !== null) {
      return {
        outcome: 'member',
        token: await this.tokens.issueMember(userId),
        expiresInSeconds: MEMBER_TOKEN_TTL_SECONDS,
      };
    }
    return {
      outcome: 'signup',
      token: await this.tokens.issueSignup(result.phoneHash),
      expiresInSeconds: SIGNUP_TOKEN_TTL_SECONDS,
    };
  }

  // Finishes sign-up for a number confirmed by /auth/verify. Under-18 and unconfirmed ages are
  // refused and no member row is created; an under-18 answer also locks the number out for a while. The date of birth is not echoed back or logged.
  @Post('signup')
  @HttpCode(201)
  @UseGuards(SignupAuthGuard)
  async signUp(
    @CurrentSignup() current: { phoneHash: string },
    @Body(new ZodValidationPipe(signupBodySchema)) body: SignupBody,
  ): Promise<SignupResponse> {
    const result = await this.signup.signUp(current.phoneHash, body.dateOfBirth);
    switch (result.outcome) {
      case 'under_age':
        throw new ForbiddenException('You must be 18 or over to use this app.');
      case 'locked_out':
        throw new ForbiddenException(
          'We cannot create an account for this number at the moment. Please try again later.',
        );
      case 'unconfirmed':
        throw new ForbiddenException(
          'We could not confirm your age, so we cannot create an account.',
        );
      case 'already_member':
        throw new ConflictException('You already have an account. Please sign in.');
      case 'created':
        return {
          token: await this.tokens.issueMember(result.userId),
          expiresInSeconds: MEMBER_TOKEN_TTL_SECONDS,
        };
    }
  }
}
