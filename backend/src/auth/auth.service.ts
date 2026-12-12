import crypto from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { parseAllowedOrigins } from '../common/utils/origins.util.js';
import { MailService } from '../mail/mail.service.js';
import type { UserEntity } from '../users/entities/user.entity.js';
import { UserStatus } from '../users/users.enums.js';
import { UsersService } from '../users/users.service.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  BCRYPT_ROUNDS,
  OTP_EXPIRY_MINUTES,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  REFRESH_GRACE_WINDOW_SECONDS,
  REFRESH_TOKEN_TTL_DAYS,
} from './auth.constants.js';
import { OtpPurpose } from './auth.enums.js';
import type {
  GenericActionResponseDto,
  LoginResponseDto,
  LogoutResponseDto,
  RefreshResponseDto,
  RegisterResponseDto,
  ResetPasswordResponseDto,
  VerifyEmailResponseDto,
} from './dto/auth-responses.dto.js';
import type { ForgotPasswordDto, ResendVerificationDto } from './dto/email-request.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import type { VerifyEmailDto } from './dto/verify-email.dto.js';
import type { AccessTokenPayload } from './guards/jwt-auth.guard.js';

const DUMMY_BCRYPT_HASH = bcrypt.hashSync(
  'eventora-dummy-timing-equalizer',
  BCRYPT_ROUNDS,
);

const MAX_BCRYPT_INPUT_BYTES = 72;

export interface LoginResult {
  body: LoginResponseDto;
  refreshToken: string;
}

export interface RefreshResult {
  body: RefreshResponseDto;
  newRefreshToken?: string;
}

interface OtpAttemptRow {
  id: string;
  code_hash: string;
}

interface RefreshUserRow {
  user_id: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly otpSecret: string;
  private readonly allowedOrigins: string[];

  constructor(
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly jwtService: JwtService,
    configService: ConfigService,
  ) {
    this.otpSecret = configService.get<string>('auth.otpSecret', '');
    const frontendUrl = configService.get<string>(
      'frontendUrl',
      'http://localhost:5173',
    );
    this.allowedOrigins = parseAllowedOrigins(frontendUrl);
  }

  assertAllowedOrigin(origin: unknown): void {
    if (typeof origin !== 'string' || !this.allowedOrigins.includes(origin)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.ORIGIN_NOT_ALLOWED,
        'Origin is not allowed.',
      );
    }
  }

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const otp = this.generateOtpCode();

    const createdUser = await this.dataSource.transaction(async (manager) => {
      const user = await this.usersService.createPendingUser(
        {
          name: dto.name,
          email: dto.email,
          passwordHash,
          rollNumber: dto.rollNumber ?? null,
        },
        manager,
      );

      const otpHash = this.computeOtpHmac(
        OtpPurpose.EMAIL_VERIFICATION,
        user.id,
        otp,
      );
      await this.upsertOtpWithCooldown(
        user.id,
        OtpPurpose.EMAIL_VERIFICATION,
        otpHash,
        manager,
      );

      return user;
    });

    await this.mailService.sendVerificationOtp(
      createdUser.email,
      otp,
      OTP_EXPIRY_MINUTES,
    );

    return {
      email: createdUser.email,
      status: createdUser.status,
      message: 'Check your email for the verification code.',
    };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<VerifyEmailResponseDto> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user || user.status !== UserStatus.PENDING_VERIFICATION) {
      throw this.invalidOtpException();
    }

    await this.verifyAndConsumeOtp(
      user.id,
      OtpPurpose.EMAIL_VERIFICATION,
      dto.otp,
      async (manager) => {
        const activated = await this.usersService.activatePendingUser(
          user.id,
          manager,
        );
        if (!activated) {
          throw this.invalidOtpException();
        }
      },
    );

    return { verified: true };
  }

  async resendVerification(
    dto: ResendVerificationDto,
  ): Promise<GenericActionResponseDto> {
    const user = await this.usersService.findByEmail(dto.email);
    if (user && user.status === UserStatus.PENDING_VERIFICATION) {
      const otp = this.generateOtpCode();
      const otpHash = this.computeOtpHmac(
        OtpPurpose.EMAIL_VERIFICATION,
        user.id,
        otp,
      );
      const issued = await this.upsertOtpWithCooldown(
        user.id,
        OtpPurpose.EMAIL_VERIFICATION,
        otpHash,
      );
      if (issued) {
        await this.mailService.sendVerificationOtp(
          user.email,
          otp,
          OTP_EXPIRY_MINUTES,
        );
      }
    }

    return {
      success: true,
      message:
        'If verification is pending for this email, a new code has been sent.',
    };
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const user = await this.usersService.findByEmail(dto.email);
    const exceedsBcryptLimit =
      Buffer.byteLength(dto.password, 'utf8') > MAX_BCRYPT_INPUT_BYTES;

    const targetHash =
      user && !exceedsBcryptLimit ? user.passwordHash : DUMMY_BCRYPT_HASH;
    const candidateInput = exceedsBcryptLimit ? 'dummy-over-limit' : dto.password;
    const passwordMatches = await bcrypt.compare(candidateInput, targetHash);

    if (!user || exceedsBcryptLimit || !passwordMatches) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_CREDENTIALS,
        'Invalid email or password.',
      );
    }

    if (user.status === UserStatus.PENDING_VERIFICATION) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Please verify your email address before logging in.',
      );
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.ACCOUNT_NOT_ACTIVE,
        'Account is not active.',
      );
    }

    const rawRefreshToken = this.generateOpaqueRefreshToken();
    const refreshTokenHash = this.hashRefreshToken(rawRefreshToken);

    await this.dataSource.query(
      `INSERT INTO public.refresh_sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [user.id, refreshTokenHash, REFRESH_TOKEN_TTL_DAYS],
    );

    const accessToken = await this.signAccessToken(user);

    return {
      body: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: this.usersService.toUserSummaryDto(user),
      },
      refreshToken: rawRefreshToken,
    };
  }

  async refresh(
    origin: unknown,
    rawRefreshToken: string | undefined,
  ): Promise<RefreshResult> {
    this.assertAllowedOrigin(origin);

    if (!rawRefreshToken || rawRefreshToken.trim().length === 0) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_REFRESH_TOKEN,
        'Refresh token is missing or invalid.',
      );
    }

    const presentedHash = this.hashRefreshToken(rawRefreshToken);
    const nextRawToken = this.generateOpaqueRefreshToken();
    const nextHash = this.hashRefreshToken(nextRawToken);

    // Step 1: Normal atomic rotation (only one concurrent caller wins).
    const [rotatedRows] = (await this.dataSource.query(
      `UPDATE public.refresh_sessions
          SET previous_token_hash = token_hash,
              previous_valid_until = now() + make_interval(secs => $1),
              token_hash = $2,
              expires_at = now() + make_interval(days => $3),
              rotated_at = now()
        WHERE token_hash = $4
          AND expires_at > now()
      RETURNING user_id`,
      [REFRESH_GRACE_WINDOW_SECONDS, nextHash, REFRESH_TOKEN_TTL_DAYS, presentedHash],
    )) as [RefreshUserRow[], number];

    if (rotatedRows.length > 0) {
      const user = await this.loadActiveUserForSession(rotatedRows[0].user_id);
      const accessToken = await this.signAccessToken(user);
      return {
        body: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        },
        newRefreshToken: nextRawToken,
      };
    }

    // Step 2: 10-second grace window (concurrent tab refresh returns access token only).
    const graceRows = (await this.dataSource.query(
      `SELECT user_id
         FROM public.refresh_sessions
        WHERE previous_token_hash = $1
          AND previous_valid_until > now()
          AND expires_at > now()`,
      [presentedHash],
    )) as RefreshUserRow[];

    if (graceRows.length > 0) {
      const user = await this.loadActiveUserForSession(graceRows[0].user_id);
      const accessToken = await this.signAccessToken(user);
      return {
        body: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        },
      };
    }

    // Step 3: Reuse after grace window -> revoke session (possible token theft).
    const [revokedRows] = (await this.dataSource.query(
      `DELETE FROM public.refresh_sessions
        WHERE previous_token_hash = $1
      RETURNING user_id`,
      [presentedHash],
    )) as [RefreshUserRow[], number];

    if (revokedRows.length > 0) {
      this.logger.warn(
        'Refresh token reuse detected after grace window; session revoked.',
      );
    }

    throw new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.INVALID_REFRESH_TOKEN,
      'Refresh token is missing or invalid.',
    );
  }

  async logout(
    origin: unknown,
    rawRefreshToken: string | undefined,
  ): Promise<LogoutResponseDto> {
    this.assertAllowedOrigin(origin);

    if (rawRefreshToken && rawRefreshToken.trim().length > 0) {
      const tokenHash = this.hashRefreshToken(rawRefreshToken);
      await this.dataSource.query(
        `DELETE FROM public.refresh_sessions WHERE token_hash = $1`,
        [tokenHash],
      );
    }

    return { success: true };
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
  ): Promise<GenericActionResponseDto> {
    const user = await this.usersService.findByEmail(dto.email);
    if (user && user.status === UserStatus.ACTIVE) {
      const otp = this.generateOtpCode();
      const otpHash = this.computeOtpHmac(
        OtpPurpose.PASSWORD_RESET,
        user.id,
        otp,
      );
      const issued = await this.upsertOtpWithCooldown(
        user.id,
        OtpPurpose.PASSWORD_RESET,
        otpHash,
      );
      if (issued) {
        await this.mailService.sendPasswordResetOtp(
          user.email,
          otp,
          OTP_EXPIRY_MINUTES,
        );
      }
    }

    return {
      success: true,
      message: 'If the account exists, a recovery code has been sent.',
    };
  }

  async resetPassword(
    dto: ResetPasswordDto,
  ): Promise<ResetPasswordResponseDto> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw this.invalidOtpException();
    }

    const newPasswordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);

    await this.verifyAndConsumeOtp(
      user.id,
      OtpPurpose.PASSWORD_RESET,
      dto.otp,
      async (manager) => {
        const updated = await this.usersService.updatePasswordHash(
          user.id,
          newPasswordHash,
          manager,
        );
        if (!updated) {
          throw this.invalidOtpException();
        }
        await manager.query(
          `DELETE FROM public.refresh_sessions WHERE user_id = $1`,
          [user.id],
        );
      },
    );

    return { passwordReset: true };
  }

  private async upsertOtpWithCooldown(
    userId: string,
    purpose: OtpPurpose,
    codeHash: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `INSERT INTO public.email_otps (user_id, purpose, code_hash, expires_at, attempts, consumed_at, last_sent_at)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4), 0, NULL, now())
       ON CONFLICT (user_id, purpose) DO UPDATE
          SET code_hash = EXCLUDED.code_hash,
              expires_at = EXCLUDED.expires_at,
              attempts = 0,
              consumed_at = NULL,
              last_sent_at = now()
        WHERE public.email_otps.last_sent_at <= now() - make_interval(secs => $5)
       RETURNING id`,
      [userId, purpose, codeHash, OTP_EXPIRY_MINUTES, OTP_RESEND_COOLDOWN_SECONDS],
    )) as Array<{ id: string }>;

    return rows.length > 0;
  }

  private async verifyAndConsumeOtp(
    userId: string,
    purpose: OtpPurpose,
    candidateOtp: string,
    onSuccessInTransaction: (manager: EntityManager) => Promise<void>,
  ): Promise<void> {
    // Count the attempt before comparing so concurrent guesses cannot exceed 5.
    const [attemptRows] = (await this.dataSource.query(
      `UPDATE public.email_otps
          SET attempts = attempts + 1
        WHERE user_id = $1
          AND purpose = $2
          AND consumed_at IS NULL
          AND expires_at > now()
          AND attempts < $3
      RETURNING id, code_hash`,
      [userId, purpose, OTP_MAX_ATTEMPTS],
    )) as [OtpAttemptRow[], number];

    const otpRow = attemptRows[0];
    if (!otpRow) {
      throw this.invalidOtpException();
    }

    const expectedHash = this.computeOtpHmac(purpose, userId, candidateOtp);
    if (!this.timingSafeHexEqual(otpRow.code_hash, expectedHash)) {
      throw this.invalidOtpException();
    }

    await this.dataSource.transaction(async (manager) => {
      const [consumedRows] = (await manager.query(
        `UPDATE public.email_otps
            SET consumed_at = now()
          WHERE id = $1
            AND consumed_at IS NULL
        RETURNING id`,
        [otpRow.id],
      )) as [Array<{ id: string }>, number];

      if (consumedRows.length === 0) {
        throw this.invalidOtpException();
      }

      await onSuccessInTransaction(manager);
    });
  }

  private async loadActiveUserForSession(userId: string): Promise<UserEntity> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_REFRESH_TOKEN,
        'Refresh token is missing or invalid.',
      );
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.ACCOUNT_NOT_ACTIVE,
        'Account is not active.',
      );
    }
    return user;
  }

  private async signAccessToken(user: UserEntity): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      isSuperAdmin: user.isSuperAdmin,
      type: 'access',
    };
    return this.jwtService.signAsync(payload);
  }

  private generateOtpCode(): string {
    return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  private computeOtpHmac(
    purpose: OtpPurpose,
    userId: string,
    otp: string,
  ): string {
    return crypto
      .createHmac('sha256', this.otpSecret)
      .update(`${purpose}:${userId}:${otp}`)
      .digest('hex');
  }

  private timingSafeHexEqual(aHex: string, bHex: string): boolean {
    const aBuf = Buffer.from(aHex, 'utf8');
    const bBuf = Buffer.from(bHex, 'utf8');
    if (aBuf.length !== bBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(aBuf, bBuf);
  }

  private generateOpaqueRefreshToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  private hashRefreshToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  private invalidOtpException(): AppException {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.INVALID_OTP,
      'Invalid or expired verification code.',
    );
  }
}
