import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { MemberLookup } from '../auth/member-lookup.js';
import { SessionTokens } from '../auth/session-tokens.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

const userId = '0b1f4a4e-5f43-4c71-9a3c-2f8d1d9b6a10';

describe('GET /me and PATCH /me', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const getMe = vi.fn();
  const updateMe = vi.fn();
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProfileController],
      providers: [
        MemberAuthGuard,
        { provide: SessionTokens, useValue: tokens },
        {
          provide: MemberLookup,
          useValue: {
            findAccessById: async () => ({ status: 'pending', dateOfBirth: '1990-01-01' }),
          },
        },
        { provide: ProfileService, useValue: { getMe, updateMe } },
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
    getMe.mockReset();
    updateMe.mockReset();
  });

  const me = { id: userId, status: 'pending', profile: null };
  const get = (bearer: string | null = token) => {
    const req = request(app.getHttpServer()).get('/me');
    return bearer === null ? req : req.set('Authorization', `Bearer ${bearer}`);
  };
  const patch = (body: unknown, bearer: string | null = token) => {
    const req = request(app.getHttpServer()).patch('/me');
    if (bearer !== null) req.set('Authorization', `Bearer ${bearer}`);
    return req.send(body as object);
  };

  it('returns the signed-in member, using the id from the token', async () => {
    getMe.mockResolvedValue(me);
    const response = await get().expect(200);
    expect(response.body).toEqual(me);
    expect(getMe).toHaveBeenCalledWith(userId);
  });

  it('needs a member token', async () => {
    await get(null).expect(401);
    await patch({ goal: 'long-term' }, null).expect(401);
    await get(await tokens.issueSignup('phone-hash')).expect(403);
    expect(getMe).not.toHaveBeenCalled();
    expect(updateMe).not.toHaveBeenCalled();
  });

  it('answers 401 when the member no longer exists', async () => {
    getMe.mockResolvedValue(null);
    await get().expect(401);
    updateMe.mockResolvedValue({ outcome: 'no_such_member' });
    await patch({ goal: 'long-term' }).expect(401);
  });

  it('passes a validated body to the service and returns the profile', async () => {
    const saved = {
      id: userId,
      status: 'pending',
      profile: { displayName: 'Amira', bio: null, goal: 'long-term' },
    };
    updateMe.mockResolvedValue({ outcome: 'updated', me: saved });

    const response = await patch({ displayName: '  Amira ', goal: 'long-term' }).expect(200);

    expect(response.body).toEqual(saved);
    expect(updateMe).toHaveBeenCalledWith(userId, { displayName: 'Amira', goal: 'long-term' });
  });

  it('asks for a name and a goal when the first save is missing one', async () => {
    updateMe.mockResolvedValue({ outcome: 'incomplete' });
    const response = await patch({ bio: 'Hello' }).expect(422);
    expect(response.body.message).toBe(
      'Add your name and what you are looking for to create your profile.',
    );
  });

  it('rejects bad input before the service, without echoing it', async () => {
    const secret = 'unlisted-goal-value';
    for (const body of [
      {},
      { goal: secret },
      { goal: null },
      { displayName: '' },
      { bio: 'x'.repeat(501) },
      { goal: 'long-term', status: 'verified' },
      { goal: 'long-term', userId: 'someone-else' },
    ]) {
      const response = await patch(body).expect(400);
      expect(JSON.stringify(response.body)).not.toContain(secret);
    }
    expect(updateMe).not.toHaveBeenCalled();
  });
});

describe('GET and PUT /me/meeting-preference', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const getMeetingPreference = vi.fn();
  const setMeetingPreference = vi.fn();
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProfileController],
      providers: [
        MemberAuthGuard,
        { provide: SessionTokens, useValue: tokens },
        {
          provide: MemberLookup,
          useValue: {
            findAccessById: async () => ({ status: 'pending', dateOfBirth: '1990-01-01' }),
          },
        },
        { provide: ProfileService, useValue: { getMeetingPreference, setMeetingPreference } },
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
    getMeetingPreference.mockReset();
    setMeetingPreference.mockReset();
  });

  const preference = { category: 'woman', wantToMeet: ['man', 'non-binary'] };
  const put = (body: unknown, bearer: string | null = token) => {
    const req = request(app.getHttpServer()).put('/me/meeting-preference');
    if (bearer !== null) req.set('Authorization', `Bearer ${bearer}`);
    return req.send(body as object);
  };

  it('needs a member token', async () => {
    await request(app.getHttpServer()).get('/me/meeting-preference').expect(401);
    await put(preference, null).expect(401);
    expect(getMeetingPreference).not.toHaveBeenCalled();
    expect(setMeetingPreference).not.toHaveBeenCalled();
  });

  it('returns the saved answers, or null, for the member in the token', async () => {
    getMeetingPreference.mockResolvedValue(preference);
    const response = await request(app.getHttpServer())
      .get('/me/meeting-preference')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body).toEqual({ meetingPreference: preference });
    expect(getMeetingPreference).toHaveBeenCalledWith(userId);

    getMeetingPreference.mockResolvedValue(null);
    const empty = await request(app.getHttpServer())
      .get('/me/meeting-preference')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(empty.body).toEqual({ meetingPreference: null });
  });

  it('saves valid answers and returns them', async () => {
    setMeetingPreference.mockResolvedValue({ outcome: 'saved', preference });
    const response = await put(preference).expect(200);
    expect(response.body).toEqual({ meetingPreference: preference });
    expect(setMeetingPreference).toHaveBeenCalledWith(userId, preference);
  });

  it('answers 403 without orientation consent', async () => {
    setMeetingPreference.mockResolvedValue({ outcome: 'consent_needed' });
    const response = await put(preference).expect(403);
    expect(response.body.message).toBe('Please agree to us storing your orientation first.');
  });

  it('rejects bad input before the service, without echoing it', async () => {
    const secret = 'unlisted-category-value';
    for (const body of [
      {},
      { category: 'woman' },
      { category: 'woman', wantToMeet: [] },
      { category: secret, wantToMeet: ['man'] },
      { category: 'woman', wantToMeet: [secret] },
      { category: 'woman', wantToMeet: ['man', 'man'] },
      { category: 'woman', wantToMeet: ['man'], userId: 'someone-else' },
    ]) {
      const response = await put(body).expect(400);
      expect(JSON.stringify(response.body)).not.toContain(secret);
    }
    expect(setMeetingPreference).not.toHaveBeenCalled();
  });
});
