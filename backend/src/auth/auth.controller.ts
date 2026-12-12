import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { Public } from '../common/decorators/public.decorator.js';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import {
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  REFRESH_TOKEN_TTL_MS,
} from './auth.constants.js';
import { AuthService } from './auth.service.js';
import {
  GenericActionResponseDto,
  LoginResponseDto,
  LogoutResponseDto,
  RefreshResponseDto,
  RegisterResponseDto,
  ResetPasswordResponseDto,
  VerifyEmailResponseDto,
} from './dto/auth-responses.dto.js';
import {
  ForgotPasswordDto,
  ResendVerificationDto,
} from './dto/email-request.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';

@ApiTags('Auth')
@Public()
@Controller('auth')
export class AuthController {
  private readonly isProduction: boolean;

  constructor(
    private readonly authService: AuthService,
    configService: ConfigService,
  ) {
    this.isProduction =
      configService.get<string>('nodeEnv', 'development') === 'production';
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Register a new customer account' })
  @ApiCreatedResponse({ type: RegisterResponseDto })
  async register(
    @Body() dto: RegisterDto,
  ): Promise<ApiSuccessEnvelope<RegisterResponseDto>> {
    const result = await this.authService.register(dto);
    return ok(result);
  }

  @Post('email/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verify registration email using 6-digit OTP' })
  @ApiOkResponse({ type: VerifyEmailResponseDto })
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
  ): Promise<ApiSuccessEnvelope<VerifyEmailResponseDto>> {
    const result = await this.authService.verifyEmail(dto);
    return ok(result);
  }

  @Post('email/resend')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Resend registration email verification OTP' })
  @ApiOkResponse({ type: GenericActionResponseDto })
  async resendVerification(
    @Body() dto: ResendVerificationDto,
  ): Promise<ApiSuccessEnvelope<GenericActionResponseDto>> {
    const result = await this.authService.resendVerification(dto);
    return ok(result);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Authenticate with email and password' })
  @ApiOkResponse({ type: LoginResponseDto })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiSuccessEnvelope<LoginResponseDto>> {
    const { body, refreshToken } = await this.authService.login(dto);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, this.buildSetCookieOptions());
    return ok(body);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh cookie and issue new access token' })
  @ApiOkResponse({ type: RefreshResponseDto })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiSuccessEnvelope<RefreshResponseDto>> {
    const origin = req.headers.origin;
    const rawCookie = this.readRefreshCookie(req);

    try {
      const { body, newRefreshToken } = await this.authService.refresh(
        origin,
        rawCookie,
      );
      if (newRefreshToken) {
        res.cookie(
          REFRESH_COOKIE_NAME,
          newRefreshToken,
          this.buildSetCookieOptions(),
        );
      }
      return ok(body);
    } catch (error) {
      if (
        error instanceof AppException &&
        (error.errorCode === ErrorCode.INVALID_REFRESH_TOKEN ||
          error.errorCode === ErrorCode.ACCOUNT_NOT_ACTIVE)
      ) {
        res.clearCookie(REFRESH_COOKIE_NAME, this.buildClearCookieOptions());
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke current refresh session and clear cookie' })
  @ApiOkResponse({ type: LogoutResponseDto })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiSuccessEnvelope<LogoutResponseDto>> {
    const origin = req.headers.origin;
    const rawCookie = this.readRefreshCookie(req);
    const result = await this.authService.logout(origin, rawCookie);
    res.clearCookie(REFRESH_COOKIE_NAME, this.buildClearCookieOptions());
    return ok(result);
  }

  @Post('password/forgot')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Request password recovery OTP' })
  @ApiOkResponse({ type: GenericActionResponseDto })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<ApiSuccessEnvelope<GenericActionResponseDto>> {
    const result = await this.authService.forgotPassword(dto);
    return ok(result);
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Reset password using recovery OTP' })
  @ApiOkResponse({ type: ResetPasswordResponseDto })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
  ): Promise<ApiSuccessEnvelope<ResetPasswordResponseDto>> {
    const result = await this.authService.resetPassword(dto);
    return ok(result);
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const raw = cookies?.[REFRESH_COOKIE_NAME];
    return typeof raw === 'string' ? raw : undefined;
  }

  private buildClearCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
    };
  }

  private buildSetCookieOptions(): CookieOptions {
    return {
      ...this.buildClearCookieOptions(),
      maxAge: REFRESH_TOKEN_TTL_MS,
    };
  }
}
