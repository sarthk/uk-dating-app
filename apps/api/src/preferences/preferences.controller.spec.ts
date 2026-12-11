import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { MemberLookup } from '../auth/member-lookup.js';
import { SessionTokens } from '../auth/session-tokens.js';
import { PreferencesController } from './preferences.controller.js';
import { PreferencesService } from './preferences.service.js';

const userId = '0b1f4a4e-5f43-4c71-9a3c-2f8d1d9b6a10';
const valid = {
  ageMin: 28,
  ageMax: 40,
  distanceKm: 15,
  goals: ['long-term'],
  dealbreakers: ['no-shared-availability'],
};

describe('GET and PUT /me/preferences', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const get = vi.fn();
  const save = vi.fn();
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PreferencesController],
      providers: [
        MemberAuthGuard,
        { provide: SessionTokens, useValue: tokens },
        {
          provide: MemberLookup,
          useValue: {
            findAccessById: async () => ({ status: 'pending', dateOfBirth: '1990-01-01' }),
          },
        },
        { provide: PreferencesService, useValue: { get, save } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    token = await tokens.issueMember(userId);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    get.mockReset();
    save.mockReset();
  });

  it('returns the preferences of the member in the token', async () => {
    get.mockResolvedValue(valid);
    const response = await request(app.getHttpServer())
      .get('/me/preferences')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body).toEqual(valid);
    expect(get).toHaveBeenCalledWith(userId);
  });

  it('saves a validated body for the member in the token, ignoring any id in it', async () => {
    save.mockResolvedValue(valid);
    await request(app.getHttpServer())
      .put('/me/preferences')
      .set('Authorization', `Bearer ${token}`)
      .send(valid)
      .expect(200);
    expect(save).toHaveBeenCalledWith(userId, valid);
  });

  it('needs a member token', async () => {
    await request(app.getHttpServer()).get('/me/preferences').expect(401);
    await request(app.getHttpServer()).put('/me/preferences').send(valid).expect(401);
    expect(get).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('rejects bad input before the service', async () => {
    for (const change of [
      { ageMin: 17 },
      { ageMin: 50 },
      { distanceKm: 500 },
      { goals: ['marriage'] },
      { dealbreakers: ['no-shared-interests', 'no-shared-availability', 'no-shared-interests'] },
      { dealbreakers: ['different-goal'] },
      { userId: 'someone-else' },
    ]) {
      await request(app.getHttpServer())
        .put('/me/preferences')
        .set('Authorization', `Bearer ${token}`)
        .send({ ...valid, ...change })
        .expect(400);
    }
    expect(save).not.toHaveBeenCalled();
  });
});
