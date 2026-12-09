import {
  createParamDecorator,
  type ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { ActiveUser } from '../interfaces/active-user.interface.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ActiveUser => {
    const request = ctx.switchToHttp().getRequest<{ user?: ActiveUser }>();
    if (!request.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return request.user;
  },
);
