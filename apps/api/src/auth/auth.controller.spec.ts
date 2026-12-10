import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ClientRateLimitGuard } from '../common/rate-limit/client-rate-limit.guard.js';
import { AuthController } from './auth.controller.js';
import { MemberLookup } from './member-lookup.js';
import { SignupService } from './signup.service.js';
import { OTP_TTL_SECONDS, OtpRateLimitedError, OtpService } from './otp.service.js';
import {
  MEMBER_TOKEN_TTL_SECONDS,
  SessionTokens,
  SIGNUP_TOKEN_TTL_SECONDS,
} from './session-tokens.js';

describe('POST /auth/otp', () => {
  let app: INestApplication;
  const requestCode = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: OtpService, useValue: { requestCode } },
        { provide: SessionTokens, useValue: {} },
        { provide: MemberLookup, useValue: {} },
        { provide: SignupService, useValue: {} },
      ],
    })
      .overrideGuard(ClientRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    requestCode.mockReset();
    requestCode.mockResolvedValue({ expiresAt: new Date() });
  });

  it('accepts a UK mobile number in any usual format and passes it on as E.164', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(202);

    expect(response.body).toEqual({ expiresInSeconds: OTP_TTL_SECONDS });
    expect(requestCode).toHaveBeenCalledExactlyOnceWith('+447700900123');
  });

  it.each([
    ['no body', undefined],
    ['an empty object', {}],
    ['a number instead of text', { phone: 7700900123 }],
    ['a landline', { phone: '0113 496 0123' }],
    ['a foreign number', { phone: '+1 415 555 0132' }],
    ['an extra field', { phone: '07700 900123', role: 'admin' }],
  ])('rejects %s with 400 and sends nothing', async (_label, body) => {
    const response = await request(app.getHttpServer()).post('/auth/otp').send(body).expect(400);

    expect(response.body.message).toBe('Invalid request');
    expect(requestCode).not.toHaveBeenCalled();
  });

  it('does not repeat the number it was given when it rejects it', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '0113 496 0123' })
      .expect(400);

    expect(JSON.stringify(response.body)).not.toContain('496');
    expect(response.body.errors).toEqual([
      { field: 'phone', message: 'Enter a UK mobile number, for example 07700 900123.' },
    ]);
  });

  it('answers 429 with Retry-After and a fixed message when the number has asked too often', async () => {
    requestCode.mockRejectedValue(new OtpRateLimitedError(240));

    const response = await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(429);

    expect(response.headers['retry-after']).toBe('240');
    expect(response.body.message).toBe(
      'You have asked for too many codes. Please wait a few minutes and try again.',
    );
    expect(JSON.stringify(response.body)).not.toContain('7700900123');
  });

  it('answers 503 with a fixed message, and no detail, when the code cannot be sent', async () => {
    requestCode.mockRejectedValue(new Error('vendor said no for +447700900123'));

    const response = await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(503);

    expect(response.body.message).toBe(
      'We could not send a code just now. Please try again shortly.',
    );
    expect(JSON.stringify(response.body)).not.toContain('7700900123');
  });
});

describe('POST /auth/verify', () => {
  let app: INestApplication;
  const verifyCode = vi.fn();
  const findIdByPhoneHash = vi.fn();
  const issueMember = vi.fn();
  const issueSignup = vi.fn();
  const body = { phone: '07700 900123', code: '123456' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: OtpService, useValue: { verifyCode } },
        { provide: SessionTokens, useValue: { issueMember, issueSignup } },
        { provide: MemberLookup, useValue: { findIdByPhoneHash } },
        { provide: SignupService, useValue: {} },
      ],
    })
      .overrideGuard(ClientRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const mock of [verifyCode, findIdByPhoneHash, issueMember, issueSignup]) mock.mockReset();
    verifyCode.mockResolvedValue({ verified: true, phoneHash: 'hash-1' });
    issueMember.mockResolvedValue('member-token');
    issueSignup.mockResolvedValue('signup-token');
  });

  it('gives an existing member a member token', async () => {
    findIdByPhoneHash.mockResolvedValue('0b1f4a4e-5f43-4c71-9a3c-2f8d1d9b6a10');

    const response = await request(app.getHttpServer()).post('/auth/verify').send(body).expect(200);

    expect(response.body).toEqual({
      outcome: 'member',
      token: 'member-token',
      expiresInSeconds: MEMBER_TOKEN_TTL_SECONDS,
    });
    expect(verifyCode).toHaveBeenCalledExactlyOnceWith('+447700900123', '123456');
    expect(issueMember).toHaveBeenCalledExactlyOnceWith('0b1f4a4e-5f43-4c71-9a3c-2f8d1d9b6a10');
    expect(issueSignup).not.toHaveBeenCalled();
  });

  it('gives a new number a short sign-up token, tied to the phone hash only', async () => {
    findIdByPhoneHash.mockResolvedValue(null);

    const response = await request(app.getHttpServer()).post('/auth/verify').send(body).expect(200);

    expect(response.body).toEqual({
      outcome: 'signup',
      token: 'signup-token',
      expiresInSeconds: SIGNUP_TOKEN_TTL_SECONDS,
    });
    expect(issueSignup).toHaveBeenCalledExactlyOnceWith('hash-1');
    expect(issueMember).not.toHaveBeenCalled();
  });

  it('answers 401 with a fixed message, and issues nothing, when the code is not accepted', async () => {
    verifyCode.mockResolvedValue({ verified: false });

    const response = await request(app.getHttpServer()).post('/auth/verify').send(body).expect(401);

    expect(response.body.message).toBe('That code is not right or has expired. Please try again.');
    expect(JSON.stringify(response.body)).not.toContain('123456');
    expect(findIdByPhoneHash).not.toHaveBeenCalled();
    expect(issueMember).not.toHaveBeenCalled();
    expect(issueSignup).not.toHaveBeenCalled();
  });

  it.each([
    ['no body', undefined],
    ['no code', { phone: '07700 900123' }],
    ['a short code', { phone: '07700 900123', code: '1234' }],
    ['a landline', { phone: '0113 496 0123', code: '123456' }],
    ['an extra field', { ...body, userId: 'someone-else' }],
  ])('rejects %s with 400 and checks nothing', async (_label, input) => {
    await request(app.getHttpServer()).post('/auth/verify').send(input).expect(400);

    expect(verifyCode).not.toHaveBeenCalled();
  });
});
