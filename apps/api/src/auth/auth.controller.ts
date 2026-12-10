import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  requestOtpBodySchema,
  type RequestOtpBody,
  type RequestOtpResponse,
} from '@uk-dating-app/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { OTP_TTL_SECONDS, OtpService } from './otp.service.js';

@Controller('auth')
export class AuthController {
  constructor(@Inject(OtpService) private readonly otp: OtpService) {}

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
}
