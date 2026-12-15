import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { REFRESH_COOKIE_NAME } from '../src/auth/auth.constants.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { parseAllowedOrigins } from '../src/common/utils/origins.util.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { UserStatus } from '../src/users/users.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

function extractOtpFromMailText(text: unknown): string {
  if (typeof text !== 'string') {
    throw new Error('Expected mail text body to be a string.');
  }
  const match = /\b(\d{6})\b/.exec(text);
  if (!match?.[1]) {
    throw new Error(`Could not find 6-digit OTP in email text: ${text}`);
  }
  return match[1];
}

function getSetCookies(headers: Record<string, unknown>): string[] {
  const raw = headers['set-cookie'];
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string');
  }
  if (typeof raw === 'string') {
    return [raw];
  }
  return [];
}

function extractRefreshCookiePair(headers: Record<string, unknown>): string {
  const cookies = getSetCookies(headers);
  const match = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!match) {
    throw new Error(`Missing ${REFRESH_COOKIE_NAME} in Set-Cookie headers.`);
  }
  return match.split(';')[0] ?? '';
}

describe('AuthModule, JwtAuthGuard & UsersController (e2e)', () => {
  const emailPrefix = 'cp3-auth-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let sendMailMock: ReturnType<typeof vi.fn<MailTransporter['sendMail']>>;
  let sentOtps: Array<{ to: string; subject: string; otp: string }>;
  let allowedOrigin: string;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);

    allowedOrigin =
      parseAllowedOrigins(process.env.FRONTEND_URL ?? 'http://localhost:5173')[0] ??
      'http://localhost:5173';

    sentOtps = [];
    sendMailMock = vi
      .fn<MailTransporter['sendMail']>()
      .mockImplementation(async (options) => {
        const otp = extractOtpFromMailText(options.text);
        sentOtps.push({
          to: String(options.to ?? ''),
          subject: String(options.subject ?? ''),
          otp,
        });
        return { messageId: `mock-${sentOtps.length}` };
      });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_TRANSPORT)
      .useValue({ sendMail: sendMailMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    sentOtps = [];
    sendMailMock.mockClear();
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
  });

  afterAll(async () => {
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
    await app.close();
    await ownerClient.end();
  });

  async function registerAndVerifyUser(
    email: string,
    password = 'correct horse battery',
    name = 'Ahmad',
  ): Promise<void> {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name, email, password, rollNumber: 'BCS-123' })
      .expect(201);

    // Activate via UsersService for fixture setup so Tests 3–5 do not burn
    // /auth/email/verify's 10/min per-IP throttle budget tested in Test 2.
    const usersService = app.get(UsersService);
    const user = await usersService.findByEmail(email);
    if (!user) {
      throw new Error(`Expected registered user for ${email}`);
    }
    const activated = await usersService.activatePendingUser(user.id);
    if (!activated) {
      throw new Error(`Failed to activate test fixture user ${email}`);
    }
  }

  it('validates registration DTO (including 72-byte UTF-8 password limit), prevents duplicate pending emails, and handles mail failure', async () => {
    const server = app.getHttpServer();
    const email = `${emailPrefix}reg@example.com`;

    // Multi-byte UTF-8 password exceeding 72 bytes (19 * 4 = 76 bytes) -> 400 VALIDATION_FAILED
    const over72Bytes = '😀'.repeat(19);
    const invalidRes = await request(server)
      .post('/api/v1/auth/register')
      .send({
        name: 'A',
        email: 'not-an-email',
        password: over72Bytes,
        extraField: 'forbidden',
      })
      .expect(400);
    expect(invalidRes.body.error).toBe(ErrorCode.VALIDATION_FAILED);

    // Register succeeds even if SMTP transport fails (02 F1.7)
    sendMailMock.mockRejectedValueOnce(new Error('SMTP temporarily down'));
    const created = await request(server)
      .post('/api/v1/auth/register')
      .send({
        name: '  Amina Tariq  ',
        email: `  ${emailPrefix}REG@Example.COM `,
        password: 'correct horse battery',
        rollNumber: '   ',
      })
      .expect(201);

    expect(created.body).toEqual({
      data: {
        email,
        status: UserStatus.PENDING_VERIFICATION,
        message: 'Check your email for the verification code.',
      },
    });

    // Re-registering same PENDING_VERIFICATION email -> 409 EMAIL_TAKEN (C-1)
    const duplicate = await request(server)
      .post('/api/v1/auth/register')
      .send({
        name: 'Another Name',
        email,
        password: 'another password 123',
      })
      .expect(409);
    expect(duplicate.body.error).toBe(ErrorCode.EMAIL_TAKEN);
  });

  it('enforces login order (password before status), resend 60s cooldown, and 5-attempt OTP lockout', async () => {
    const server = app.getHttpServer();
    const email = `${emailPrefix}otp@example.com`;
    const password = 'correct horse battery';

    await request(server)
      .post('/api/v1/auth/register')
      .send({ name: 'Bilal', email, password })
      .expect(201);

    const firstOtp = sentOtps[0]?.otp;
    expect(firstOtp).toMatch(/^\d{6}$/);

    // Wrong password on PENDING_VERIFICATION -> 401 INVALID_CREDENTIALS (not EMAIL_NOT_VERIFIED)
    const wrongPassPending = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password' })
      .expect(401);
    expect(wrongPassPending.body.error).toBe(ErrorCode.INVALID_CREDENTIALS);

    // Correct password on PENDING_VERIFICATION -> 403 EMAIL_NOT_VERIFIED
    const rightPassPending = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(403);
    expect(rightPassPending.body.error).toBe(ErrorCode.EMAIL_NOT_VERIFIED);

    // Resend within 60s cooldown -> 200 generic body, no second email sent
    const resendCooldown = await request(server)
      .post('/api/v1/auth/email/resend')
      .send({ email })
      .expect(200);
    expect(resendCooldown.body.data.success).toBe(true);
    expect(sentOtps).toHaveLength(1);

    // Move last_sent_at back > 60s -> resend issues a new OTP and invalidates older one
    await dataSource.query(
      `UPDATE public.email_otps SET last_sent_at = now() - interval '61 seconds'
        WHERE user_id = (SELECT id FROM public.users WHERE email = $1)`,
      [email],
    );
    await request(server)
      .post('/api/v1/auth/email/resend')
      .send({ email })
      .expect(200);
    expect(sentOtps).toHaveLength(2);
    const secondOtp = sentOtps[1]?.otp;
    expect(secondOtp).toMatch(/^\d{6}$/);

    // Old OTP must fail if different; and 5 wrong attempts lock out the OTP row
    const wrongOtp = secondOtp === '000000' ? '999999' : '000000';
    for (let i = 0; i < 5; i++) {
      const bad = await request(server)
        .post('/api/v1/auth/email/verify')
        .send({ email, otp: wrongOtp })
        .expect(400);
      expect(bad.body.error).toBe(ErrorCode.INVALID_OTP);
    }

    // 6th attempt even with the right OTP fails with 400 INVALID_OTP (attempts = 5 exhausted)
    const sixth = await request(server)
      .post('/api/v1/auth/email/verify')
      .send({ email, otp: secondOtp })
      .expect(400);
    expect(sixth.body.error).toBe(ErrorCode.INVALID_OTP);

    // After another 61s cooldown, resend resets attempts=0; verify expired OTP fails with 400 INVALID_OTP
    await dataSource.query(
      `UPDATE public.email_otps SET last_sent_at = now() - interval '61 seconds'
        WHERE user_id = (SELECT id FROM public.users WHERE email = $1)`,
      [email],
    );
    await request(server)
      .post('/api/v1/auth/email/resend')
      .send({ email })
      .expect(200);
    const thirdOtp = sentOtps[2]?.otp;

    await dataSource.query(
      `UPDATE public.email_otps SET expires_at = now() - interval '1 minute', last_sent_at = now() - interval '61 seconds'
        WHERE user_id = (SELECT id FROM public.users WHERE email = $1)`,
      [email],
    );
    const expiredVerify = await request(server)
      .post('/api/v1/auth/email/verify')
      .send({ email, otp: thirdOtp })
      .expect(400);
    expect(expiredVerify.body.error).toBe(ErrorCode.INVALID_OTP);

    await request(server)
      .post('/api/v1/auth/email/resend')
      .send({ email })
      .expect(200);
    const fourthOtp = sentOtps[3]?.otp;

    const verified = await request(server)
      .post('/api/v1/auth/email/verify')
      .send({ email, otp: fourthOtp })
      .expect(200);
    expect(verified.body).toEqual({ data: { verified: true } });

    // Reusing consumed OTP -> 400 INVALID_OTP
    await request(server)
      .post('/api/v1/auth/email/verify')
      .send({ email, otp: fourthOtp })
      .expect(400);

    // Activated user logs in successfully
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.accessToken).toEqual(expect.any(String));
      });
  });

  it('protects /users/me via JwtAuthGuard (live status check) and sets secure refresh cookie attributes', async () => {
    const server = app.getHttpServer();
    const email = `${emailPrefix}me@example.com`;
    const password = 'correct horse battery';

    await registerAndVerifyUser(email, password, 'Sana');

    // Unauthenticated /users/me -> 401 UNAUTHORIZED
    const unauth = await request(server).get('/api/v1/users/me').expect(401);
    expect(unauth.body.error).toBe(ErrorCode.UNAUTHORIZED);

    // Login
    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    expect(loginRes.body.data).toMatchObject({
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        name: 'Sana',
        email,
        rollNumber: 'BCS-123',
        status: UserStatus.ACTIVE,
        isSuperAdmin: false,
      },
    });
    expect(loginRes.body.data.accessToken).toEqual(expect.any(String));

    const cookies = getSetCookies(loginRes.headers);
    const refreshCookieHeader = cookies.find((c) =>
      c.startsWith(`${REFRESH_COOKIE_NAME}=`),
    );
    expect(refreshCookieHeader).toBeDefined();
    expect(refreshCookieHeader).toContain('Path=/api/v1/auth');
    expect(refreshCookieHeader).toContain('HttpOnly');
    expect(refreshCookieHeader).toContain('SameSite=Lax');

    const accessToken = loginRes.body.data.accessToken as string;

    // GET /users/me succeeds for ACTIVE user
    const meRes = await request(server)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(meRes.body).toEqual({ data: loginRes.body.data.user });
    expect(meRes.body.data).not.toHaveProperty('passwordHash');

    // Suspend user in DB while JWT is still valid -> live status check rejects with 403 ACCOUNT_NOT_ACTIVE
    await dataSource.query(
      `UPDATE public.users SET status = 'SUSPENDED' WHERE email = $1`,
      [email],
    );
    const suspendedMe = await request(server)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);
    expect(suspendedMe.body.error).toBe(ErrorCode.ACCOUNT_NOT_ACTIVE);

    // Suspended login -> 403 ACCOUNT_NOT_ACTIVE (after password check)
    const suspendedLogin = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(403);
    expect(suspendedLogin.body.error).toBe(ErrorCode.ACCOUNT_NOT_ACTIVE);
  });

  it('handles refresh Origin check, rotation, 10s grace window, reuse theft revocation, and logout', async () => {
    const server = app.getHttpServer();
    const email = `${emailPrefix}refresh@example.com`;
    const password = 'correct horse battery';

    await registerAndVerifyUser(email, password, 'Zain');

    const loginRes1 = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const cookie1 = extractRefreshCookiePair(loginRes1.headers);

    // Second independent login session (multi-device)
    const loginRes2 = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const cookie2 = extractRefreshCookiePair(loginRes2.headers);

    // Missing or disallowed Origin -> 403 ORIGIN_NOT_ALLOWED (without clearing cookie)
    const missingOrigin = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie1)
      .expect(403);
    expect(missingOrigin.body.error).toBe(ErrorCode.ORIGIN_NOT_ALLOWED);

    const badOrigin = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://attacker.example.com')
      .set('Cookie', cookie1)
      .expect(403);
    expect(badOrigin.body.error).toBe(ErrorCode.ORIGIN_NOT_ALLOWED);

    // Concurrent refresh with cookie1 -> both succeed (one rotates, one hits 10s grace window)
    const [r1, r2] = await Promise.all([
      request(server)
        .post('/api/v1/auth/refresh')
        .set('Origin', allowedOrigin)
        .set('Cookie', cookie1),
      request(server)
        .post('/api/v1/auth/refresh')
        .set('Origin', allowedOrigin)
        .set('Cookie', cookie1),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const withSetCookie = [r1, r2].filter(
      (res) => getSetCookies(res.headers).length > 0,
    );
    const withoutSetCookie = [r1, r2].filter(
      (res) => getSetCookies(res.headers).length === 0,
    );
    expect(withSetCookie).toHaveLength(1);
    expect(withoutSetCookie).toHaveLength(1);

    const rotatedCookie1 = extractRefreshCookiePair(withSetCookie[0]!.headers);

    // Replay cookie1 AFTER 10s grace window -> 401 INVALID_REFRESH_TOKEN + revokes whole session (including rotatedCookie1!)
    await dataSource.query(
      `UPDATE public.refresh_sessions
          SET previous_valid_until = now() - interval '1 second'
        WHERE user_id = (SELECT id FROM public.users WHERE email = $1)
          AND previous_token_hash IS NOT NULL`,
      [email],
    );

    const reuseRes = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', cookie1)
      .expect(401);
    expect(reuseRes.body.error).toBe(ErrorCode.INVALID_REFRESH_TOKEN);

    // Even rotatedCookie1 of session 1 is now dead!
    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', rotatedCookie1)
      .expect(401);

    // Session 2 (cookie2) was untouched and still works!
    const refresh2 = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', cookie2)
      .expect(200);
    const rotatedCookie2 = extractRefreshCookiePair(refresh2.headers);

    // Logout with disallowed Origin -> 403 ORIGIN_NOT_ALLOWED
    await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', rotatedCookie2)
      .expect(403);

    // Logout with allowed Origin deletes session 2 and clears cookie
    const logoutRes = await request(server)
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', rotatedCookie2)
      .expect(200);
    expect(logoutRes.body).toEqual({ data: { success: true } });

    // Reusing rotatedCookie2 after logout fails with 401
    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', rotatedCookie2)
      .expect(401);

    // Idempotent logout without cookie -> 200
    const idempotentLogout = await request(server)
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .expect(200);
    expect(idempotentLogout.body).toEqual({ data: { success: true } });
  });

  it('supports forgotPassword + resetPassword (revoking all refresh sessions) and enforces 10/min auth throttle', async () => {
    const server = app.getHttpServer();
    const email = `${emailPrefix}reset@example.com`;
    const oldPassword = 'old horse battery';
    const newPassword = 'new horse battery 2026';

    await registerAndVerifyUser(email, oldPassword, 'Tariq');

    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword })
      .expect(200);
    const sessionCookie = extractRefreshCookiePair(loginRes.headers);

    // Unknown email forgotPassword returns identical 200 without sending email
    const forgotUnknown = await request(server)
      .post('/api/v1/auth/password/forgot')
      .send({ email: `${emailPrefix}nobody@example.com` })
      .expect(200);
    expect(forgotUnknown.body.data.success).toBe(true);
    const beforeCount = sentOtps.length;

    const forgotActive = await request(server)
      .post('/api/v1/auth/password/forgot')
      .send({ email })
      .expect(200);
    expect(forgotActive.body).toEqual(forgotUnknown.body);
    expect(sentOtps).toHaveLength(beforeCount + 1);

    const resetOtp = sentOtps[sentOtps.length - 1]!.otp;

    const resetRes = await request(server)
      .post('/api/v1/auth/password/reset')
      .send({ email, otp: resetOtp, newPassword })
      .expect(200);
    expect(resetRes.body).toEqual({ data: { passwordReset: true } });

    // All refresh sessions were revoked (FR-AUTH-12)
    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', sessionCookie)
      .expect(401);

    // Old password rejected, new password accepted
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword })
      .expect(401);
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: newPassword })
      .expect(200);

    // Per-IP 10/min rate limit on /auth/password/forgot -> eventually returns 429 RATE_LIMITED
    let hitRateLimit = false;
    for (let i = 0; i < 12; i++) {
      const res = await request(server)
        .post('/api/v1/auth/password/forgot')
        .send({ email: `${emailPrefix}throttle-${i}@example.com` });
      if (res.status === 429) {
        expect(res.headers['retry-after']).toBeDefined();
        expect(res.body).toEqual({
          statusCode: 429,
          error: ErrorCode.RATE_LIMITED,
          message: 'Too many requests. Please try again later.',
        });
        hitRateLimit = true;
        break;
      }
      expect(res.status).toBe(200);
    }
    expect(hitRateLimit).toBe(true);
  });
});
