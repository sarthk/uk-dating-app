import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { type DailyMatches, DailyMatchesService } from './daily-matches.service.js';

// The member's own daily batch. The id comes from the token, never the request.
@Controller('matches')
@UseGuards(MemberAuthGuard)
export class MatchesController {
  constructor(@Inject(DailyMatchesService) private readonly matches: DailyMatchesService) {}

  @Get('daily')
  daily(@CurrentUser() member: CurrentMember): Promise<DailyMatches> {
    return this.matches.today(member.userId);
  }
}
