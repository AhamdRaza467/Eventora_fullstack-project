import { type ExecutionContext, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { UserStatus } from '../../users/users.enums.js';
import { type UsersService } from '../../users/users.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

function createHttpContext(headers: Record<string, unknown> = {}) {
  const request: { headers: Record<string, unknown>; user?: unknown } = {
    headers,
  };
  const context = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  const validUserId = '550e8400-e29b-41d4-a716-446655440000';
  let reflector: { getAllAndOverride: ReturnType<typeof vi.fn> };
  let jwtService: { verifyAsync: ReturnType<typeof vi.fn> };
  let usersService: { findById: ReturnType<typeof vi.fn> };
  let guard: JwtAuthGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
    jwtService = { verifyAsync: vi.fn() };
    usersService = { findById: vi.fn() };
    const configService = {
      get: vi.fn().mockReturnValue('test-access-secret-with-32-plus-chars'),
    } as unknown as ConfigService;

    guard = new JwtAuthGuard(
      reflector as unknown as Reflector,
      jwtService as unknown as JwtService,
      usersService as unknown as UsersService,
      configService,
    );
  });

  it('allows @Public() routes without checking Authorization header', async () => {
    reflector.getAllAndOverride.mockReturnValueOnce(true);
    const { context } = createHttpContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects missing or malformed Bearer token with 401 UNAUTHORIZED', async () => {
    const { context } = createHttpContext({});

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });

    const { context: badScheme } = createHttpContext({
      authorization: 'Basic abc123',
    });
    await expect(guard.canActivate(badScheme)).rejects.toBeInstanceOf(AppException);
  });

  it('rejects invalid JWT or wrong token type/sub with 401 UNAUTHORIZED', async () => {
    jwtService.verifyAsync.mockRejectedValueOnce(new Error('invalid signature'));
    const { context } = createHttpContext({ authorization: 'Bearer bad.jwt' });

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });

    jwtService.verifyAsync.mockResolvedValueOnce({
      sub: 'not-a-uuid',
      type: 'access',
    });
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });
    expect(usersService.findById).not.toHaveBeenCalled();
  });

  it('rejects missing user with 401 and non-ACTIVE user with 403 ACCOUNT_NOT_ACTIVE', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: validUserId,
      email: 'ahmad@example.com',
      isSuperAdmin: false,
      type: 'access',
    });
    usersService.findById.mockResolvedValueOnce(null);

    const { context } = createHttpContext({ authorization: 'Bearer valid.jwt' });
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });

    usersService.findById.mockResolvedValueOnce({
      id: validUserId,
      email: 'ahmad@example.com',
      isSuperAdmin: false,
      status: UserStatus.SUSPENDED,
    });

    try {
      await guard.canActivate(context);
      expect.unreachable('Expected ACCOUNT_NOT_ACTIVE');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((error as AppException).errorCode).toBe(ErrorCode.ACCOUNT_NOT_ACTIVE);
    }
  });

  it('populates request.user from live ACTIVE user record', async () => {
    jwtService.verifyAsync.mockResolvedValueOnce({
      sub: validUserId,
      email: 'stale@example.com',
      isSuperAdmin: false,
      type: 'access',
    });
    usersService.findById.mockResolvedValueOnce({
      id: validUserId,
      email: 'fresh@example.com',
      isSuperAdmin: true,
      status: UserStatus.ACTIVE,
    });

    const { context, request } = createHttpContext({
      authorization: 'Bearer valid.jwt',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: validUserId,
      email: 'fresh@example.com',
      isSuperAdmin: true,
    });
  });
});
