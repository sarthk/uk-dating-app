import { Body, Controller, Get, Inject, Put, UseGuards } from '@nestjs/common';
import {
  type Preferences,
  type PreferencesBody,
  preferencesBodySchema,
} from '@uk-dating-app/shared';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PreferencesService } from './preferences.service.js';

// The member's own preferences. The id comes from the token, never the request.
@Controller('me/preferences')
@UseGuards(MemberAuthGuard)
export class PreferencesController {
  constructor(@Inject(PreferencesService) private readonly preferences: PreferencesService) {}

  @Get()
  get(@CurrentUser() member: CurrentMember): Promise<Preferences> {
    return this.preferences.get(member.userId);
  }

  @Put()
  save(
    @CurrentUser() member: CurrentMember,
    @Body(new ZodValidationPipe(preferencesBodySchema)) body: PreferencesBody,
  ): Promise<Preferences> {
    return this.preferences.save(member.userId, body);
  }
}
