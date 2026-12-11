import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Put,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { type ConsentBody, type ConsentState, consentBodySchema } from '@uk-dating-app/shared';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ConsentService } from './consent.service.js';

// A member's own consent choices. The member id comes from the token, never the body.
@Controller('consents')
@UseGuards(MemberAuthGuard)
export class ConsentController {
  constructor(@Inject(ConsentService) private readonly consent: ConsentService) {}

  @Get()
  current(@CurrentUser() member: CurrentMember): Promise<ConsentState> {
    return this.consent.current(member.userId);
  }

  // Gives (true) or withdraws (false) consent for each kind. Withdrawal is as easy as giving.
  @Put()
  @HttpCode(200)
  async save(
    @CurrentUser() member: CurrentMember,
    @Body(new ZodValidationPipe(consentBodySchema)) body: ConsentBody,
  ): Promise<ConsentState> {
    const result = await this.consent.save(
      member.userId,
      { gender: body.gender, orientation: body.orientation, face_check: body.face_check },
      body.wordingVersion,
    );
    switch (result.outcome) {
      case 'saved':
        return result.state;
      case 'stale_wording':
        throw new ConflictException(
          'The wording of these choices has changed. Please read them again and confirm.',
        );
      case 'no_such_member':
        throw new UnauthorizedException('Please sign in again.');
    }
  }
}
