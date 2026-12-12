import { HttpStatus } from '@nestjs/common';
import { type DataSource } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { type OrganizationsService } from '../organizations/organizations.service.js';
import { NotificationRefType, NotificationType } from './notifications.enums.js';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const notifId = '660e8400-e29b-41d4-a716-446655440001';
  let dataSource: { query: ReturnType<typeof vi.fn> };
  let organizationsService: { getOrgAdminUserIds: ReturnType<typeof vi.fn> };
  let service: NotificationsService;

  beforeEach(() => {
    dataSource = { query: vi.fn() };
    organizationsService = { getOrgAdminUserIds: vi.fn() };
    service = new NotificationsService(
      dataSource as unknown as DataSource,
      organizationsService as unknown as OrganizationsService,
    );
  });

  it('marks one notification read idempotently and throws 404 when absent', async () => {
    const now = new Date('2026-12-12T11:00:00.000Z');
    dataSource.query.mockResolvedValueOnce([
      [
        {
          id: notifId,
          type: NotificationType.TICKET_PURCHASED,
          title: 'Tickets ready',
          body: 'Your tickets have been issued.',
          ref_type: NotificationRefType.ORDER,
          ref_id: '770e8400-e29b-41d4-a716-446655440002',
          read_at: now,
          created_at: now,
        },
      ],
      1,
    ]);

    const res = await service.markOneRead(userId, notifId);
    expect(res.readAt).toBe(now.toISOString());

    dataSource.query.mockResolvedValueOnce([[], 0]);
    try {
      await service.markOneRead(userId, notifId);
      expect.unreachable('Expected NOTIFICATION_NOT_FOUND');
    } catch (err) {
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
      expect((err as AppException).errorCode).toBe(
        ErrorCode.NOTIFICATION_NOT_FOUND,
      );
    }
  });

  it('deduplicates recipients, chunks bulk inserts at 1000, and swallows DB errors safely', async () => {
    const ids = Array.from({ length: 1005 }, (_, i) => `user-${i}`);
    ids.push('user-0', 'user-1'); // duplicates

    dataSource.query.mockResolvedValue([]);
    await service.notifyUsers(ids, {
      type: NotificationType.EVENT_CANCELLED,
      title: 'Event cancelled',
      body: 'Developer Summit has been cancelled.',
      refType: NotificationRefType.EVENT,
      refId: notifId,
    });

    expect(dataSource.query).toHaveBeenCalledTimes(2);
    const firstChunk = dataSource.query.mock.calls[0]?.[1]?.[0] as string[];
    const secondChunk = dataSource.query.mock.calls[1]?.[1]?.[0] as string[];
    expect(firstChunk).toHaveLength(1000);
    expect(secondChunk).toHaveLength(5);

    dataSource.query.mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(
      service.notifyUsers([userId], {
        type: NotificationType.PAYMENT_FAILED,
        title: 'Payment failed',
        body: 'Payment could not be completed.',
      }),
    ).resolves.toBeUndefined();
  });

  it('notifies organization admins while excluding the acting admin', async () => {
    organizationsService.getOrgAdminUserIds.mockResolvedValueOnce([
      'admin-1',
      'admin-2',
    ]);
    dataSource.query.mockResolvedValueOnce([]);

    await service.notifyOrgAdmins(
      'org-1',
      {
        type: NotificationType.EVENT_UPDATED,
        title: 'Event updated',
        body: 'Start time changed.',
      },
      'admin-1',
    );

    expect(dataSource.query).toHaveBeenCalledTimes(1);
    expect(dataSource.query.mock.calls[0]?.[1]?.[0]).toEqual(['admin-2']);
  });
});
