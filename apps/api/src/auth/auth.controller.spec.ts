import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from './auth.controller.js';
import { OTP_TTL_SECONDS, OtpService } from './otp.service.js';

describe('POST /auth/otp', () => {
  let app: INestApplication;
  const requestCode = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: OtpService, useValue: { requestCode } }],
    }).compile();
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
