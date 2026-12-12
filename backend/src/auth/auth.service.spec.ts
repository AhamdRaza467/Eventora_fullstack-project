import crypto from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { type MailService } from '../mail/mail.service.js';
import { type UserEntity } from '../users/entities/user.entity.js';
import { UserStatus } from '../users/users.enums.js';
import { type UsersService } from '../users/users.service.js';
import { OtpPurpose } from './auth.enums.js';
import { AuthService } from './auth.service.js';

function makeUser(overrides: Partial<UserEntity> = {}): UserEntity {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Ahmad',
    email: 'ahmad@example.com',
    passwordHash: bcrypt.hashSync('correct horse battery', 4),
    rollNumber: 'BCS-123',
    status: UserStatus.ACTIVE,
    isSuperAdmin: false,
    createdAt: new Date('2026-12-10T00:00:00Z'),
    updatedAt: new Date('2026-12-10T00:00:00Z'),
    ...overrides,
  };
}

describe('AuthService', () => {
  const otpSecret = 'unit-test-otp-secret-at-least-32-chars!!';
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let manager: { query: ReturnType<typeof vi.fn> };
  let usersService: {
    findById: ReturnType<typeof vi.fn>;
    findByEmail: ReturnType<typeof vi.fn>;
    createPendingUser: ReturnType<typeof vi.fn>;
    activatePendingUser: ReturnType<typeof vi.fn>;
    updatePasswordHash: ReturnType<typeof vi.fn>;
    toUserSummaryDto: ReturnType<typeof vi.fn>;
  };
  let mailService: {
    sendVerificationOtp: ReturnType<typeof vi.fn>;
    sendPasswordResetOtp: ReturnType<typeof vi.fn>;
  };
  let jwtService: { signAsync: ReturnType<typeof vi.fn> };
  let service: AuthService;

  beforeEach(() => {
    manager = { query: vi.fn().mockResolvedValue([[{ id: 'otp-1' }], 1]) };
    dataSource = {
      query: vi.fn(),
      transaction: vi.fn(
        async (cb: (txManager: EntityManager) => Promise<unknown>) =>
          cb(manager as unknown as EntityManager),
      ),
    };
    usersService = {
      findById: vi.fn(),
      findByEmail: vi.fn(),
      createPendingUser: vi.fn(),
      activatePendingUser: vi.fn().mockResolvedValue(true),
      updatePasswordHash: vi.fn().mockResolvedValue(true),
      toUserSummaryDto: vi.fn((user: UserEntity) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        rollNumber: user.rollNumber,
        status: user.status,
        isSuperAdmin: user.isSuperAdmin,
      })),
    };
    mailService = {
      sendVerificationOtp: vi.fn().mockResolvedValue({ delivered: true }),
      sendPasswordResetOtp: vi.fn().mockResolvedValue({ delivered: true }),
    };
    jwtService = {
      signAsync: vi.fn().mockResolvedValue('signed.jwt.token'),
    };
    const configService = {
      get: vi.fn((key: string, fallback?: unknown) => {
        if (key === 'auth.otpSecret') return otpSecret;
        if (key === 'frontendUrl') return 'http://localhost:5173';
        return fallback;
      }),
    } as unknown as ConfigService;

    service = new AuthService(
      dataSource as unknown as DataSource,
      usersService as unknown as UsersService,
      mailService as unknown as MailService,
      jwtService as unknown as JwtService,
      configService,
    );
  });

  it('registers pending user in transaction, sends OTP after commit, and succeeds even if email fails', async () => {
    const pendingUser = makeUser({ status: UserStatus.PENDING_VERIFICATION });
    usersService.createPendingUser.mockResolvedValueOnce(pendingUser);
    manager.query.mockResolvedValueOnce([{ id: 'otp-1' }]);
    mailService.sendVerificationOtp.mockResolvedValueOnce({ delivered: false });

    const res = await service.register({
      name: 'Ahmad',
      email: 'ahmad@example.com',
      password: 'correct horse battery',
      rollNumber: 'BCS-123',
    });

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(usersService.createPendingUser).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Ahmad',
        email: 'ahmad@example.com',
        rollNumber: 'BCS-123',
      }),
      manager,
    );
    expect(mailService.sendVerificationOtp).toHaveBeenCalledWith(
      pendingUser.email,
      expect.stringMatching(/^\d{6}$/),
      10,
    );
    expect(res).toEqual({
      email: pendingUser.email,
      status: UserStatus.PENDING_VERIFICATION,
      message: 'Check your email for the verification code.',
    });
  });

  it('verifies OTP with constant-time HMAC check and activates pending user in transaction', async () => {
    const pendingUser = makeUser({ status: UserStatus.PENDING_VERIFICATION });
    const otp = '654321';
    const expectedHash = crypto
      .createHmac('sha256', otpSecret)
      .update(`${OtpPurpose.EMAIL_VERIFICATION}:${pendingUser.id}:${otp}`)
      .digest('hex');

    usersService.findByEmail.mockResolvedValue(pendingUser);
    dataSource.query.mockResolvedValueOnce([
      [{ id: 'otp-row-1', code_hash: expectedHash }],
      1,
    ]);
    manager.query.mockResolvedValueOnce([[{ id: 'otp-row-1' }], 1]);

    await expect(
      service.verifyEmail({ email: pendingUser.email, otp }),
    ).resolves.toEqual({ verified: true });
    expect(usersService.activatePendingUser).toHaveBeenCalledWith(
      pendingUser.id,
      manager,
    );

    // Wrong OTP does not start transaction
    dataSource.query.mockResolvedValueOnce([
      [{ id: 'otp-row-1', code_hash: expectedHash }],
      1,
    ]);
    await expect(
      service.verifyEmail({ email: pendingUser.email, otp: '000000' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INVALID_OTP });
  });

  it('returns identical generic 200 on resendVerification when cooldown blocks or user is absent', async () => {
    usersService.findByEmail.mockResolvedValueOnce(null);
    const unknownRes = await service.resendVerification({
      email: 'nobody@example.com',
    });
    expect(unknownRes.success).toBe(true);
    expect(mailService.sendVerificationOtp).not.toHaveBeenCalled();

    const pendingUser = makeUser({ status: UserStatus.PENDING_VERIFICATION });
    usersService.findByEmail.mockResolvedValueOnce(pendingUser);
    dataSource.query.mockResolvedValueOnce([]); // cooldown blocked -> 0 rows
    const cooldownRes = await service.resendVerification({
      email: pendingUser.email,
    });
    expect(cooldownRes).toEqual(unknownRes);
    expect(mailService.sendVerificationOtp).not.toHaveBeenCalled();
  });

  it('checks password before status on login and returns distinct errors only after password matches', async () => {
    usersService.findByEmail.mockResolvedValueOnce(null);
    await expect(
      service.login({ email: 'missing@example.com', password: 'password123' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INVALID_CREDENTIALS });

    const pending = makeUser({ status: UserStatus.PENDING_VERIFICATION });
    usersService.findByEmail.mockResolvedValueOnce(pending);
    await expect(
      service.login({ email: pending.email, password: 'wrong-password' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INVALID_CREDENTIALS });

    usersService.findByEmail.mockResolvedValueOnce(pending);
    await expect(
      service.login({ email: pending.email, password: 'correct horse battery' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.EMAIL_NOT_VERIFIED });

    const suspended = makeUser({ status: UserStatus.SUSPENDED });
    usersService.findByEmail.mockResolvedValueOnce(suspended);
    await expect(
      service.login({ email: suspended.email, password: 'correct horse battery' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.ACCOUNT_NOT_ACTIVE });
  });

  it('enforces Origin check, normal rotation, 10s grace window, and reuse revocation on refresh', async () => {
    await expect(
      service.refresh('https://evil.example.com', 'raw-token'),
    ).rejects.toMatchObject({ errorCode: ErrorCode.ORIGIN_NOT_ALLOWED });

    await expect(
      service.refresh('http://localhost:5173', undefined),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INVALID_REFRESH_TOKEN });

    const activeUser = makeUser();
    usersService.findById.mockResolvedValue(activeUser);

    // Normal rotation -> newRefreshToken returned
    dataSource.query.mockResolvedValueOnce([[{ user_id: activeUser.id }], 1]);
    const rotated = await service.refresh('http://localhost:5173', 'token-1');
    expect(rotated.newRefreshToken).toMatch(/^[0-9a-f]{64}$/);
    expect(rotated.body.accessToken).toBe('signed.jwt.token');

    // Grace window -> no newRefreshToken
    dataSource.query.mockResolvedValueOnce([[], 0]); // Step 1 miss
    dataSource.query.mockResolvedValueOnce([{ user_id: activeUser.id }]); // Step 2 hit
    const grace = await service.refresh('http://localhost:5173', 'token-1');
    expect(grace.newRefreshToken).toBeUndefined();
    expect(grace.body.accessToken).toBe('signed.jwt.token');

    // Reuse after grace window -> Step 3 revokes session and throws 401
    dataSource.query.mockResolvedValueOnce([[], 0]); // Step 1 miss
    dataSource.query.mockResolvedValueOnce([]); // Step 2 miss
    dataSource.query.mockResolvedValueOnce([[{ user_id: activeUser.id }], 1]); // Step 3 delete
    await expect(
      service.refresh('http://localhost:5173', 'token-1'),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INVALID_REFRESH_TOKEN });
  });

  it('resets password and revokes all refresh sessions in one transaction', async () => {
    const activeUser = makeUser();
    const otp = '112233';
    const expectedHash = crypto
      .createHmac('sha256', otpSecret)
      .update(`${OtpPurpose.PASSWORD_RESET}:${activeUser.id}:${otp}`)
      .digest('hex');

    usersService.findByEmail.mockResolvedValueOnce(activeUser);
    dataSource.query.mockResolvedValueOnce([
      [{ id: 'otp-reset-1', code_hash: expectedHash }],
      1,
    ]);
    manager.query
      .mockResolvedValueOnce([[{ id: 'otp-reset-1' }], 1])
      .mockResolvedValueOnce([[], 2]);

    const res = await service.resetPassword({
      email: activeUser.email,
      otp,
      newPassword: 'a new strong passphrase',
    });

    expect(res).toEqual({ passwordReset: true });
    expect(usersService.updatePasswordHash).toHaveBeenCalledWith(
      activeUser.id,
      expect.stringMatching(/^\$2[aby]\$/),
      manager,
    );
    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM public.refresh_sessions WHERE user_id = $1',
      [activeUser.id],
    );
  });

  it('throws 403 ORIGIN_NOT_ALLOWED on logout with missing Origin and succeeds idempotently without cookie', async () => {
    try {
      await service.logout(undefined, undefined);
      expect.unreachable('Expected ORIGIN_NOT_ALLOWED');
    } catch (err) {
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((err as AppException).errorCode).toBe(ErrorCode.ORIGIN_NOT_ALLOWED);
    }

    await expect(
      service.logout('http://localhost:5173', undefined),
    ).resolves.toEqual({ success: true });
    expect(dataSource.query).not.toHaveBeenCalled();
  });
});
