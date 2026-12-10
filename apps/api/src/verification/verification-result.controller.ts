import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { type VerificationResultBody, verificationResultBodySchema } from '@uk-dating-app/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { VendorSecretGuard } from './vendor-secret.guard.js';
import { VerificationService } from './verification.service.js';

// Where the face-check vendor delivers a result. Not a member route: the vendor has no member
// token, so it proves itself with the shared secret instead.
@Controller('verification')
export class VerificationResultController {
  constructor(@Inject(VerificationService) private readonly verification: VerificationService) {}

  // Answers 204 whether or not the result was new, so a vendor retry is harmless and the answer
  // never reveals which references exist.
  @Post('result')
  @HttpCode(204)
  @UseGuards(VendorSecretGuard)
  async receiveResult(
    @Body(new ZodValidationPipe(verificationResultBodySchema)) body: VerificationResultBody,
  ): Promise<void> {
    await this.verification.recordResult(body.reference, body.outcome);
  }
}
