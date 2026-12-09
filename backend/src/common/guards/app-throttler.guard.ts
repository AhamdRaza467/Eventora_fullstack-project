import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { ActiveUser } from '../interfaces/active-user.interface.js';

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    const user = req.user as ActiveUser | undefined;
    if (user?.id) {
      return `user:${user.id}`;
    }
    const ipTracker = await super.getTracker(req);
    return `ip:${ipTracker}`;
  }
}
