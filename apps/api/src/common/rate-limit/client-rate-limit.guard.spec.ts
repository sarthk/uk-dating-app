import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from '../../auth/auth.controller.js';
import { MemberLookup } from '../../auth/member-lookup.js';
import { OtpService } from '../../auth/otp.service.js';
import { SessionTokens } from '../../auth/session-tokens.js';
import { SignupService } from '../../auth/signup.service.js';
import { CLIENT_RATE_LIMITER, ClientRateLimitGuard, clientKey } from './client-rate-limit.guard.js';
import { FixedWindowLimiter } from './fixed-window-limiter.js';

describe('ClientRateLimitGuard on the sign-in routes', () => {
  let app: INestApplication;
  const requestCode = vi.fn();
  const verifyCode = vi.fn();
  let now: number;

  beforeEach(async () => {
    now = 5_000_000;
    requestCode.mockReset().mockResolvedValue({ expiresAt: new Date() });
    verifyCode.mockReset().mockResolvedValue({ verified: false });
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: OtpService, useValue: { requestCode, verifyCode } },
        { provide: SessionTokens, useValue: {} },
        { provide: MemberLookup, useValue: {} },
        { provide: SignupService, useValue: {} },
        { provide: CLIENT_RATE_LIMITER, useValue: new FixedWindowLimiter(4, 60_000, () => now) },
        ClientRateLimitGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const otp = (body: object = { phone: '07700 900123' }) =>
    request(app.getHttpServer()).post('/auth/otp').send(body);
  const verify = (body: object = { phone: '07700 900123', code: '123456' }) =>
    request(app.getHttpServer()).post('/auth/verify').send(body);

  it('refuses with 429 and Retry-After once an address has used its requests', async () => {
    await otp().expect(202);
    await otp().expect(202);
    await otp().expect(202);
    await otp().expect(202);

    const response = await otp().expect(429);

    expect(response.headers['retry-after']).toBe('60');
    expect(response.body.message).toBe(
      'Too many requests. Please wait a few minutes and try again.',
    );
    expect(requestCode).toHaveBeenCalledTimes(4);
  });

  it('shares one count between requesting and checking codes', async () => {
    await otp().expect(202);
    await verify().expect(401);
    await otp().expect(202);
    await verify().expect(401);

    await verify().expect(429);
    await otp().expect(429);
    expect(verifyCode).toHaveBeenCalledTimes(2);
  });

  it('counts malformed requests, so junk cannot be used to flood', async () => {
    await otp({}).expect(400);
    await otp({ phone: 'nonsense' }).expect(400);
    await verify({}).expect(400);
    await verify({ phone: '07700 900123', code: 'abcdef' }).expect(400);

    await otp().expect(429);
    expect(requestCode).not.toHaveBeenCalled();
  });

  it('lets the address back in when the window has passed', async () => {
    for (let count = 0; count < 4; count += 1) await otp().expect(202);
    await otp().expect(429);

    now += 60_000;
    await otp().expect(202);
  });

  it('ignores a forged X-Forwarded-For header', async () => {
    for (let count = 0; count < 4; count += 1) {
      await otp().set('X-Forwarded-For', `203.0.113.${count}`).expect(202);
    }

    await otp().set('X-Forwarded-For', '203.0.113.99').expect(429);
  });
});

describe('clientKey', () => {
  it('keeps IPv4 and IPv4-mapped addresses whole', () => {
    expect(clientKey('203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('::ffff:203.0.113.7')).toBe('::ffff:203.0.113.7');
  });

  it('counts every address in one IPv6 /64 as the same client', () => {
    const key = clientKey('2001:db8:abcd:12::1');
    expect(clientKey('2001:db8:abcd:12:ffff:ffff:ffff:ffff')).toBe(key);
    expect(clientKey('2001:0db8:abcd:0012:0:0:0:5')).toBe(key);
    expect(clientKey('2001:DB8:ABCD:12::9%eth0')).toBe(key);
  });

  it('keeps different /64 prefixes apart', () => {
    expect(clientKey('2001:db8:abcd:12::1')).not.toBe(clientKey('2001:db8:abcd:13::1'));
    expect(clientKey('2001:db8:abcd:12::1')).not.toBe(clientKey('2001:db8:abce:12::1'));
  });

  it('handles short forms and a missing address', () => {
    expect(clientKey('::1')).toBe('0:0:0:0::/64');
    expect(clientKey('::')).toBe('0:0:0:0::/64');
    expect(clientKey(undefined)).toBe('unknown');
  });
});
