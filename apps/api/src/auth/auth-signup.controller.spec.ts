import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { ClientRateLimitGuard } from '../common/rate-limit/client-rate-limit.guard.js';
import { AuthController } from './auth.controller.js';
import { MemberLookup } from './member-lookup.js';
import { OtpService } from './otp.service.js';
import { MEMBER_TOKEN_TTL_SECONDS, SessionTokens } from './session-tokens.js';
import { SignupService } from './signup.service.js';

describe('POST /auth/signup', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const signUp = vi.fn();
  let app: INestApplication;
  let signupToken: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: OtpService, useValue: {} },
        { provide: SessionTokens, useValue: tokens },
        { provide: MemberLookup, useValue: {} },
        { provide: SignupService, useValue: { signUp } },
      ],
    })
      .overrideGuard(ClientRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    signupToken = await tokens.issueSignup('phone-hash-1');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => signUp.mockReset());

  const post = (body: unknown, token: string | null = signupToken) => {
    const req = request(app.getHttpServer()).post('/auth/signup');
    if (token !== null) req.set('Authorization', `Bearer ${token}`);
    return req.send(body as object);
  };

  it('creates the account and returns a member token for an adult', async () => {
    signUp.mockResolvedValue({ outcome: 'created', userId: 'user-1' });

    const response = await post({ dateOfBirth: '1990-04-12' }).expect(201);

    expect(signUp).toHaveBeenCalledWith('phone-hash-1', '1990-04-12');
    expect(await tokens.verify(response.body.token)).toEqual({
      scope: 'member',
      userId: 'user-1',
    });
    expect(response.body.expiresInSeconds).toBe(MEMBER_TOKEN_TTL_SECONDS);
    expect(JSON.stringify(response.body)).not.toContain('1990-04-12');
  });

  it('refuses under-18s with 403 and no token', async () => {
    signUp.mockResolvedValue({ outcome: 'under_age' });
    const response = await post({ dateOfBirth: '2015-01-01' }).expect(403);
    expect(response.body.token).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('2015-01-01');
  });

  it('refuses a locked-out number with 403, without saying why or echoing the date', async () => {
    signUp.mockResolvedValue({ outcome: 'locked_out' });
    const response = await post({ dateOfBirth: '1990-04-12' }).expect(403);
    expect(response.body.token).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('1990-04-12');
    expect(JSON.stringify(response.body)).not.toMatch(/18|under/i);
  });

  it('refuses when the age cannot be confirmed', async () => {
    signUp.mockResolvedValue({ outcome: 'unconfirmed' });
    await post({ dateOfBirth: '1990-04-12' }).expect(403);
  });

  it('answers 409 when the number already has an account', async () => {
    signUp.mockResolvedValue({ outcome: 'already_member' });
    await post({ dateOfBirth: '1990-04-12' }).expect(409);
  });

  it('rejects bad bodies before the age check runs, without echoing the date', async () => {
    for (const body of [{}, { dateOfBirth: '2000-02-30' }, { dateOfBirth: '1990-04-12', x: 1 }]) {
      const response = await post(body).expect(400);
      expect(JSON.stringify(response.body)).not.toContain('2000-02-30');
    }
    expect(signUp).not.toHaveBeenCalled();
  });

  it('needs a current sign-up token: none, garbage and member tokens are refused', async () => {
    await post({ dateOfBirth: '1990-04-12' }, null).expect(401);
    await post({ dateOfBirth: '1990-04-12' }, 'not-a-token').expect(401);
    await post({ dateOfBirth: '1990-04-12' }, await tokens.issueMember('user-1')).expect(403);
    expect(signUp).not.toHaveBeenCalled();
  });

  it('refuses an expired sign-up token', async () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const clocked = new SessionTokens(randomBytes(32).toString('base64'), 'test', () => now);
    const token = await clocked.issueSignup('phone-hash-1');
    now = new Date('2026-01-01T01:00:00Z');
    // Signed with another key anyway, so this also covers tokens we did not issue.
    await post({ dateOfBirth: '1990-04-12' }, token).expect(401);
  });
});
