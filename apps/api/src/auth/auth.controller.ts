import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  requestOtpBodySchema,
  verifyOtpBodySchema,
  type RequestOtpBody,
  type RequestOtpResponse,
  type VerifyOtpBody,
  type VerifyOtpResponse,
} from '@uk-dating-app/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MemberLookup } from './member-lookup.js';
import { OTP_TTL_SECONDS, OtpService } from './otp.service.js';
import {
  MEMBER_TOKEN_TTL_SECONDS,
  SessionTokens,
  SIGNUP_TOKEN_TTL_SECONDS,
} from './session-tokens.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(OtpService) private readonly otp: OtpService,
    @Inject(SessionTokens) private readonly tokens: SessionTokens,
    @Inject(MemberLookup) private readonly members: MemberLookup,
  ) {}

  // Always answers the same way whether or not the number belongs to a member, so it cannot be
  // used to find out who has an account. The code itself only ever goes out by SMS.
  @Post('otp')
  @HttpCode(202)
  async requestCode(
    @Body(new ZodValidationPipe(requestOtpBodySchema)) body: RequestOtpBody,
  ): Promise<RequestOtpResponse> {
    try {
      await this.otp.requestCode(body.phone);
    } catch {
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
}
