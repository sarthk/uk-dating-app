import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { Controller, Get, type INestApplication, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { type CurrentMember, CurrentUser } from './current-user.js';
import { MemberAuthGuard } from './member-auth.guard.js';
import { MemberLookup, type MemberStatus } from './member-lookup.js';
import { MEMBER_TOKEN_TTL_SECONDS, SessionTokens } from './session-tokens.js';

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
  const findStatusById = vi.fn<(id: string) => Promise<MemberStatus | null>>();
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: [
        MemberAuthGuard,
        { provide: SessionTokens, useValue: tokens },
        { provide: MemberLookup, useValue: { findStatusById } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    findStatusById.mockReset();
    findStatusById.mockResolvedValue('verified');
  });

  const get = (authorization?: string) => {
    const call = request(app.getHttpServer()).get('/probe');
    return authorization === undefined ? call : call.set('Authorization', authorization);
  };

  it('lets a current member token through and gives the route that member only', async () => {
    const token = await tokens.issueMember(userId);

    const response = await get(`Bearer ${token}`).expect(200);

    expect(response.body).toEqual({ userId });
    expect(findStatusById).toHaveBeenCalledExactlyOnceWith(userId);
  });

  it('lets a member who has not finished the face check through', async () => {
    findStatusById.mockResolvedValue('pending');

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
    expect(findStatusById).not.toHaveBeenCalled();
  });

  it('answers 401 for a token signed with another key', async () => {
    const other = new SessionTokens(randomBytes(32).toString('base64'), 'test');

    await get(`Bearer ${await other.issueMember(userId)}`).expect(401);
  });

  it('answers 401 for an expired token', async () => {
    const eightDaysAgo = new Date(Date.now() - (MEMBER_TOKEN_TTL_SECONDS + 86_400) * 1000);
    const old = new SessionTokens(key, 'test', () => eightDaysAgo);

    await get(`Bearer ${await old.issueMember(userId)}`).expect(401);
    expect(findStatusById).not.toHaveBeenCalled();
  });

  it('answers 403 for a sign-up token, which is not a member', async () => {
    const response = await get(`Bearer ${await tokens.issueSignup('some-phone-hash')}`).expect(403);

    expect(response.body.message).toBe('Finish signing up to use this.');
    expect(findStatusById).not.toHaveBeenCalled();
  });

  it('answers 403 for a suspended member even though the token is still valid', async () => {
    findStatusById.mockResolvedValue('suspended');

    const response = await get(`Bearer ${await tokens.issueMember(userId)}`).expect(403);

    expect(response.body.message).toBe('This account is suspended.');
  });

  it('answers 401 when the member no longer exists', async () => {
    findStatusById.mockResolvedValue(null);

    await get(`Bearer ${await tokens.issueMember(userId)}`).expect(401);
  });
});
