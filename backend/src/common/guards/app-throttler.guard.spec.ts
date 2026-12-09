import { Reflector } from '@nestjs/core';
import { type ThrottlerStorage } from '@nestjs/throttler';
import { AppThrottlerGuard } from './app-throttler.guard.js';

class TestableAppThrottlerGuard extends AppThrottlerGuard {
  async exposeGetTracker(req: Record<string, unknown>): Promise<string> {
    return this.getTracker(req);
  }
}

describe('AppThrottlerGuard', () => {
  let guard: TestableAppThrottlerGuard;

  beforeEach(async () => {
    const mockStorage: ThrottlerStorage = {
      increment: vi.fn(),
    };
    guard = new TestableAppThrottlerGuard(
      [{ name: 'default', ttl: 60_000, limit: 10 }],
      mockStorage,
      new Reflector(),
    );
    await guard.onModuleInit();
  });

  it('tracks authenticated requests by user id', async () => {
    const tracker = await guard.exposeGetTracker({
      user: { id: '550e8400-e29b-41d4-a716-446655440000', email: 'a@b.com', isSuperAdmin: false },
      ip: '127.0.0.1',
    });

    expect(tracker).toBe('user:550e8400-e29b-41d4-a716-446655440000');
  });

  it('tracks unauthenticated requests by normalized IP', async () => {
    const ipv4Tracker = await guard.exposeGetTracker({ ip: '203.0.113.42' });
    expect(ipv4Tracker).toBe('ip:203.0.113.42');

    const mappedTracker = await guard.exposeGetTracker({ ip: '::ffff:203.0.113.42' });
    expect(mappedTracker).toMatch(/^ip:/);
  });
});
