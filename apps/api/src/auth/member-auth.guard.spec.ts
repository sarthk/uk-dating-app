import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { Controller, Get, type INestApplication, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { type CurrentMember, CurrentUser } from './current-user.js';
import { MemberAuthGuard } from './member-auth.guard.js';
import { type MemberAccess, MemberLookup } from './member-lookup.js';
import { MEMBER_TOKEN_TTL_SECONDS, SessionTokens } from './session-tokens.js';

const yearsAgo = (years: number, daysOffset = 0): string => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
};

const userId = '0b1f4a4e-5f43-4c71-9a3c-2f8d1d9b6a10';

@Controller('probe')
class ProbeController {
  @Get()
  @UseGuards(MemberAuthGuard)
  whoAmI(@CurrentUser() member: CurrentMember) {
    return { userId: member.userId };
  }
}

describe('MemberAuthGuard and @CurrentUser()', () => {
  const key = randomBytes(32).toString('base64');
  const tokens = new SessionTokens(key, 'test');
  const findAccessById = vi.fn<(id: string) => Promise<MemberAccess | null>>();
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: [
        MemberAuthGuard,
        { provide: SessionTokens, useValue: tokens },
        { provide: MemberLookup, useValue: { findAccessById } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    findAccessById.mockReset();
    findAccessById.mockResolvedValue({ status: 'verified', dateOfBirth: yearsAgo(30) });
  });

  const get = (authorization?: string) => {
    const call = request(app.getHttpServer()).get('/probe');
    return authorization === undefined ? call : call.set('Authorization', authorization);
  };

  it('lets a current member token through and gives the route that member only', async () => {
    const token = await tokens.issueMember(userId);

    const response = await get(`Bearer ${token}`).expect(200);

    expect(response.body).toEqual({ userId });
    expect(findAccessById).toHaveBeenCalledExactlyOnceWith(userId);
  });

  it('lets a member who has not finished the face check through', async () => {
    findAccessById.mockResolvedValue({ status: 'pending', dateOfBirth: yearsAgo(30) });

    await get(`Bearer ${await tokens.issueMember(userId)}`).expect(200);
  });

  it.each([
    ['no header', undefined],
    ['the wrong scheme', 'Basic abc'],
    ['an empty token', 'Bearer '],
    ['a made-up token', 'Bearer not-a-token'],
    ['two tokens', 'Bearer a b'],
  ])('answers 401 for %s', async (_label, header) => {
    const response = await get(header).expect(401);

    expect(response.body.message).toBe('Please sign in again.');
    expect(findAccessById).not.toHaveBeenCalled();
  });

  it('answers 401 for a token signed with another key', async () => {
    const other = new SessionTokens(randomBytes(32).toString('base64'), 'test');

    await get(`Bearer ${await other.issueMember(userId)}`).expect(401);
  });

  it('answers 401 for an expired token', async () => {
    const eightDaysAgo = new Date(Date.now() - (MEMBER_TOKEN_TTL_SECONDS + 86_400) * 1000);
    const old = new SessionTokens(key, 'test', () => eightDaysAgo);

    await get(`Bearer ${await old.issueMember(userId)}`).expect(401);
    expect(findAccessById).not.toHaveBeenCalled();
  });

  it('answers 403 for a sign-up token, which is not a member', async () => {
    const response = await get(`Bearer ${await tokens.issueSignup('some-phone-hash')}`).expect(403);

    expect(response.body.message).toBe('Finish signing up to use this.');
    expect(findAccessById).not.toHaveBeenCalled();
  });

  it('answers 403 for a suspended member even though the token is still valid', async () => {
    findAccessById.mockResolvedValue({ status: 'suspended', dateOfBirth: yearsAgo(30) });

    const response = await get(`Bearer ${await tokens.issueMember(userId)}`).expect(403);

    expect(response.body.message).toBe('This account is suspended.');
  });

  it('answers 401 when the member no longer exists', async () => {
    findAccessById.mockResolvedValue(null);

    await get(`Bearer ${await tokens.issueMember(userId)}`).expect(401);
  });

  it('answers 403 for an under-18 account, even a verified one with a valid token', async () => {
    findAccessById.mockResolvedValue({ status: 'verified', dateOfBirth: yearsAgo(18, 2) });

    const response = await get(`Bearer ${await tokens.issueMember(userId)}`).expect(403);

    expect(response.body.message).toBe('You must be 18 or over to use this app.');
    expect(JSON.stringify(response.body)).not.toContain(yearsAgo(18, 2));
  });

  it('lets someone through on the day they turn 18', async () => {
    findAccessById.mockResolvedValue({ status: 'verified', dateOfBirth: yearsAgo(18) });

    await get(`Bearer ${await tokens.issueMember(userId)}`).expect(200);
  });

  it('refuses an account whose stored date of birth is not a real past date', async () => {
    for (const dateOfBirth of ['2999-01-01', '2000-02-30', 'garbage']) {
      findAccessById.mockResolvedValue({ status: 'verified', dateOfBirth });
      await get(`Bearer ${await tokens.issueMember(userId)}`).expect(403);
    }
  });

  it('re-checks the stored date of birth on every request, not once per token', async () => {
    const token = await tokens.issueMember(userId);
    findAccessById.mockResolvedValueOnce({ status: 'verified', dateOfBirth: yearsAgo(30) });
    findAccessById.mockResolvedValueOnce({ status: 'verified', dateOfBirth: yearsAgo(15) });

    await get(`Bearer ${token}`).expect(200);
    await get(`Bearer ${token}`).expect(403);
    expect(findAccessById).toHaveBeenCalledTimes(2);
  });
});
