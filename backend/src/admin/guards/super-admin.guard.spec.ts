import { type ExecutionContext, HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { SuperAdminGuard } from './super-admin.guard.js';

function createContext(user?: { id: string; email: string; isSuperAdmin: boolean }) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('SuperAdminGuard', () => {
  const guard = new SuperAdminGuard();

  it('throws 401 UNAUTHORIZED when user is absent', () => {
    expect(() => guard.canActivate(createContext(undefined))).toThrowError(
      AppException,
    );
  });

  it('throws 403 FORBIDDEN for non-super-admin users', () => {
    try {
      guard.canActivate(
        createContext({
          id: '550e8400-e29b-41d4-a716-446655440000',
          email: 'user@example.com',
          isSuperAdmin: false,
        }),
      );
      expect.unreachable('Expected FORBIDDEN');
    } catch (err) {
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((err as AppException).errorCode).toBe(ErrorCode.FORBIDDEN);
    }
  });

  it('allows super-admin users', () => {
    expect(
      guard.canActivate(
        createContext({
          id: '550e8400-e29b-41d4-a716-446655440000',
          email: 'admin@example.com',
          isSuperAdmin: true,
        }),
      ),
    ).toBe(true);
  });
});
