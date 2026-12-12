import { Body, Controller, Get, type INestApplication, Param, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SkipThrottle } from '@nestjs/throttler';
import { IsEmail, IsString } from 'class-validator';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { Public } from '../src/common/decorators/public.decorator.js';
import { ok } from '../src/common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../src/common/pipes/parse-uuid-v4.pipe.js';
import { configureApp } from '../src/common/setup-app.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

class CreateProbeUserDto {
  @IsString()
  name!: string;

  @IsEmail()
  email!: string;
}

class UpdateStatusProbeDto {
  @IsString()
  status!: string;
}

@Public()
@SkipThrottle()
@Controller('db-probe')
class DbProbeController {
  constructor(private readonly dataSource: DataSource) {}

  @Post('users')
  async createUser(@Body() dto: CreateProbeUserDto) {
    const rows = (await this.dataSource.query(
      `INSERT INTO public.users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, status`,
      [dto.name, dto.email.toLowerCase(), 'probe-bcrypt-hash'],
    )) as Array<{ id: string; status: string }>;
    return ok(rows[0]);
  }

  @Post('users/:id/status')
  async updateStatus(
    @Param('id', ParseUuidV4Pipe) id: string,
    @Body() dto: UpdateStatusProbeDto,
  ) {
    await this.dataSource.query(
      'UPDATE public.users SET status = $1 WHERE id = $2',
      [dto.status, id],
    );
    return ok({ updated: true });
  }

  @Get('users/:id/lock')
  async lockUser(@Param('id', ParseUuidV4Pipe) id: string) {
    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [id]);
    });
    return ok({ locked: true });
  }
}

describe('PostgreSQL M01-M02 & AllExceptionsFilter Integration (e2e)', () => {
  const emailPrefix = 'h2-probe-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [DbProbeController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
  });

  afterAll(async () => {
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
    await app.close();
    await ownerClient.end();
  });

  it('maps real PostgreSQL QueryFailedError (23505 uq_users_email and EV409 trigger) via AllExceptionsFilter', async () => {
    const email = `${emailPrefix}filter@example.com`;
    const created = await request(app.getHttpServer())
      .post('/api/v1/db-probe/users')
      .send({ name: 'Probe One', email })
      .expect(201);

    const userId = created.body.data.id as string;

    const duplicate = await request(app.getHttpServer())
      .post('/api/v1/db-probe/users')
      .send({ name: 'Probe Two', email })
      .expect(409);

    expect(duplicate.body).toEqual({
      statusCode: 409,
      error: 'EMAIL_TAKEN',
      message: 'An account with this email already exists.',
    });
    expect(JSON.stringify(duplicate.body)).not.toContain('uq_users_email');
    expect(JSON.stringify(duplicate.body)).not.toContain('23505');

    await request(app.getHttpServer())
      .post(`/api/v1/db-probe/users/${userId}/status`)
      .send({ status: 'ACTIVE' })
      .expect(201);

    const illegal = await request(app.getHttpServer())
      .post(`/api/v1/db-probe/users/${userId}/status`)
      .send({ status: 'PENDING_VERIFICATION' })
      .expect(409);

    expect(illegal.body).toEqual({
      statusCode: 409,
      error: 'INVALID_TRANSITION',
      message: 'The current state does not allow this action.',
    });
  });

  it('enforces users check constraints, updated_at trigger, and valid status transitions', async () => {
    // ck_users_email_normalized
    await expect(
      dataSource.query(
        'INSERT INTO public.users (name, email, password_hash) VALUES ($1, $2, $3)',
        ['Valid Name', `${emailPrefix}UPPER@example.com`, 'hash'],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23514', constraint: 'ck_users_email_normalized' } });

    // ck_users_name
    await expect(
      dataSource.query(
        'INSERT INTO public.users (name, email, password_hash) VALUES ($1, $2, $3)',
        [' A ', `${emailPrefix}short@example.com`, 'hash'],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23514', constraint: 'ck_users_name' } });

    // ck_users_super_admin_active
    await expect(
      dataSource.query(
        'INSERT INTO public.users (name, email, password_hash, status, is_super_admin) VALUES ($1, $2, $3, $4, $5)',
        ['Admin', `${emailPrefix}sa@example.com`, 'hash', 'PENDING_VERIFICATION', true],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23514', constraint: 'ck_users_super_admin_active' } });

    // trg_users_updated_at & valid status cycle
    const inserted = (await dataSource.query(
      'INSERT INTO public.users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, created_at, updated_at',
      ['Cycle User', `${emailPrefix}cycle@example.com`, 'hash'],
    )) as Array<{ id: string; created_at: Date; updated_at: Date }>;
    const userId = inserted[0].id;

    await new Promise((resolve) => setTimeout(resolve, 25));
    await dataSource.query("UPDATE public.users SET status = 'ACTIVE' WHERE id = $1", [userId]);
    await dataSource.query("UPDATE public.users SET status = 'SUSPENDED' WHERE id = $1", [userId]);
    const updated = (await dataSource.query(
      'SELECT status, updated_at FROM public.users WHERE id = $1',
      [userId],
    )) as Array<{ status: string; updated_at: Date }>;

    expect(updated[0].status).toBe('SUSPENDED');
    expect(updated[0].updated_at.getTime()).toBeGreaterThan(inserted[0].updated_at.getTime());
  });

  it('enforces email_otps and refresh_sessions constraints and ON DELETE CASCADE', async () => {
    const [user] = (await dataSource.query(
      'INSERT INTO public.users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      ['Cascade User', `${emailPrefix}cascade@example.com`, 'hash'],
    )) as Array<{ id: string }>;

    // email_otps valid insert + duplicate (user_id, purpose) rejection + attempts > 5 rejection
    await dataSource.query(
      `INSERT INTO public.email_otps (user_id, purpose, code_hash, expires_at, attempts)
       VALUES ($1, 'EMAIL_VERIFICATION', 'hmac1', now() + interval '10 minutes', 5)`,
      [user.id],
    );

    await expect(
      dataSource.query(
        `INSERT INTO public.email_otps (user_id, purpose, code_hash, expires_at)
         VALUES ($1, 'EMAIL_VERIFICATION', 'hmac2', now() + interval '10 minutes')`,
        [user.id],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23505', constraint: 'uq_email_otps_user_purpose' } });

    await expect(
      dataSource.query(
        `UPDATE public.email_otps SET attempts = 6 WHERE user_id = $1 AND purpose = 'EMAIL_VERIFICATION'`,
        [user.id],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23514', constraint: 'ck_email_otps_attempts' } });

    // refresh_sessions ck_refresh_sessions_previous + unique token_hash
    const hashA = 'a'.repeat(64);
    const hashB = 'b'.repeat(64);
    await expect(
      dataSource.query(
        `INSERT INTO public.refresh_sessions (user_id, token_hash, previous_token_hash, expires_at)
         VALUES ($1, $2, $3, now() + interval '7 days')`,
        [user.id, hashA, hashB],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23514', constraint: 'ck_refresh_sessions_previous' } });

    await dataSource.query(
      `INSERT INTO public.refresh_sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '7 days')`,
      [user.id, hashA],
    );

    await expect(
      dataSource.query(
        `INSERT INTO public.refresh_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + interval '7 days')`,
        [user.id, hashA],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23505', constraint: 'uq_refresh_sessions_token_hash' } });

    // ON DELETE CASCADE verified via elevated ownerClient on eventora_test
    await ownerClient.query('DELETE FROM public.users WHERE id = $1', [user.id]);

    const remainingOtps = (await dataSource.query(
      'SELECT count(*)::int AS cnt FROM public.email_otps WHERE user_id = $1',
      [user.id],
    )) as Array<{ cnt: number }>;
    const remainingSessions = (await dataSource.query(
      'SELECT count(*)::int AS cnt FROM public.refresh_sessions WHERE user_id = $1',
      [user.id],
    )) as Array<{ cnt: number }>;

    expect(remainingOtps[0].cnt).toBe(0);
    expect(remainingSessions[0].cnt).toBe(0);
  });

  it('enforces least-privilege runtime permissions and sequence inserts for eventora_app', async () => {
    const [user] = (await dataSource.query(
      'INSERT INTO public.users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      ['Priv User', `${emailPrefix}priv@example.com`, 'hash'],
    )) as Array<{ id: string }>;

    // eventora_app cannot DELETE from users or CREATE TABLE
    await expect(
      dataSource.query('DELETE FROM public.users WHERE id = $1', [user.id]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });

    await expect(
      dataSource.query('CREATE TABLE public._runtime_forbidden (id int)'),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });

    // eventora_app CAN delete from email_otps and refresh_sessions
    await dataSource.query(
      `INSERT INTO public.email_otps (user_id, purpose, code_hash, expires_at)
       VALUES ($1, 'EMAIL_VERIFICATION', 'hmac', now() + interval '10 minutes')`,
      [user.id],
    );
    const [, deletedOtpCount] = (await dataSource.query(
      'DELETE FROM public.email_otps WHERE user_id = $1',
      [user.id],
    )) as [unknown[], number];
    expect(deletedOtpCount).toBe(1);

    // Sequence-backed table created by eventora_owner is usable by eventora_app via default privileges
    await ownerClient.query(
      'CREATE TABLE public._h2_seq_probe (id serial PRIMARY KEY, label text NOT NULL)',
    );
    try {
      const insertedSeq = (await dataSource.query(
        "INSERT INTO public._h2_seq_probe (label) VALUES ('runtime-seq') RETURNING id, label",
      )) as Array<{ id: number; label: string }>;
      expect(insertedSeq[0]).toEqual({ id: 1, label: 'runtime-seq' });
    } finally {
      await ownerClient.query('DROP TABLE IF EXISTS public._h2_seq_probe');
    }
  });

  it('maps eventora_app lock_timeout (55P03) to HTTP 503 SERVICE_BUSY', async () => {
    const [user] = (await dataSource.query(
      'INSERT INTO public.users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      ['Lock User', `${emailPrefix}lock@example.com`, 'hash'],
    )) as Array<{ id: string }>;

    await ownerClient.query('BEGIN');
    try {
      await ownerClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]);

      const blocked = await request(app.getHttpServer())
        .get(`/api/v1/db-probe/users/${user.id}/lock`)
        .expect(503);

      expect(blocked.body).toEqual({
        statusCode: 503,
        error: 'SERVICE_BUSY',
        message: 'The service is temporarily busy. Please try again.',
      });
    } finally {
      await ownerClient.query('ROLLBACK');
    }
  });
});
