import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Patch,
  UnauthorizedException,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import {
  type MeResponse,
  type UpdateProfileBody,
  updateProfileBodySchema,
} from '@uk-dating-app/shared';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ProfileService } from './profile.service.js';

@Controller('me')
@UseGuards(MemberAuthGuard)
export class ProfileController {
  constructor(@Inject(ProfileService) private readonly profiles: ProfileService) {}

  // The signed-in member's own account and profile. The id comes from the token, never the request.
  @Get()
  async getMe(@CurrentUser() member: CurrentMember): Promise<MeResponse> {
    const me = await this.profiles.getMe(member.userId);
    if (me === null) {
      throw new UnauthorizedException('Please sign in again.');
    }
    return me;
  }

  @Patch()
  async updateMe(
    @CurrentUser() member: CurrentMember,
    @Body(new ZodValidationPipe(updateProfileBodySchema)) body: UpdateProfileBody,
  ): Promise<MeResponse> {
    const result = await this.profiles.updateMe(member.userId, body);
    switch (result.outcome) {
      case 'updated':
        return result.me;
      case 'incomplete':
        throw new UnprocessableEntityException(
          'Add your name and what you are looking for to create your profile.',
        );
      case 'consent_needed':
        throw new ForbiddenException(`Please agree to us storing your ${result.field} first.`);
      case 'no_such_member':
        throw new UnauthorizedException('Please sign in again.');
    }
  }
}
