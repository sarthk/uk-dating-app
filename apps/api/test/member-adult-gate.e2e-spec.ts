import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { Controller, Get, type INestApplication, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { type CurrentMember, CurrentUser } from '../src/auth/current-user.js';
import { MemberAuthGuard } from '../src/auth/member-auth.guard.js';
import { MemberLookup } from '../src/auth/member-lookup.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const yearsAgo = (years: number, daysOffset = 0): string => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
};

@Controller('probe')
class ProbeController {
  @Get()
  @UseGuards(MemberAuthGuard)
  whoAmI(@CurrentUser() member: CurrentMember) {
    return { userId: member.userId };
  }
}

// Member routes re-read the stored date of birth, so a row that should never exist (an under-18
// account from old data, a bad import) still cannot reach anything behind the guard.
describe.skipIf(!adminUrl)('adult gate on member routes against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url });
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: [
        MemberAuthGuard,
        { provide: SessionTokens, useValue: tokens },
        { provide: MemberLookup, useValue: new MemberLookup(pool) },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await testDb.drop();
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE users CASCADE');
  });

  async function insertWithDob(dob: string, status = 'verified'): Promise<string> {
    const { rows } = await testDb.client.query<{ id: string }>(
      'INSERT INTO users (phone_hash, dob, status) VALUES ($1, $2, $3) RETURNING id',
      [randomBytes(8).toString('hex'), dob, status],
    );
    return (rows[0] as { id: string }).id;
  }

  const get = async (userId: string) =>
    request(app.getHttpServer())
      .get('/probe')
      .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`);

  it('reads the stored date of birth as YYYY-MM-DD', async () => {
    const id = await insertWithDob('1995-05-05');
    const access = await new MemberLookup(pool).findAccessById(id);
    expect(access).toEqual({ status: 'verified', dateOfBirth: '1995-05-05' });
  });

  it('lets an adult member in', async () => {
    const id = await insertWithDob(yearsAgo(30));
    await get(id).then((response) => expect(response.status).toBe(200));
  });

  it('refuses an under-18 row with 403 even though it is verified', async () => {
    const id = await insertWithDob(yearsAgo(17), 'verified');
    const response = await get(id);
    expect(response.status).toBe(403);
    expect(JSON.stringify(response.body)).not.toContain(yearsAgo(17));
  });

  it('refuses someone just under 18 and admits them the day they turn 18', async () => {
    const almost = await insertWithDob(yearsAgo(18, 2));
    const turned = await insertWithDob(yearsAgo(18));
    expect((await get(almost)).status).toBe(403);
    expect((await get(turned)).status).toBe(200);
  });
});
