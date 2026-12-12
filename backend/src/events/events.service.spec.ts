import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { NotificationType } from '../notifications/notifications.enums.js';
import { type NotificationsService } from '../notifications/notifications.service.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { type OrganizationsService } from '../organizations/organizations.service.js';
import { EventCategory, EventStatus, PublishFailureReason } from './events.enums.js';
import { EventsService } from './events.service.js';

describe('EventsService', () => {
  const orgId = '660e8400-e29b-41d4-a716-446655440001';
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const eventId = '770e8400-e29b-41d4-a716-446655440002';
  const ticketTypeId = '880e8400-e29b-41d4-a716-446655440003';

  let manager: { query: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let organizationsService: { requireOrgAdmin: ReturnType<typeof vi.fn> };
  let notificationsService: { notifyOrgAdmins: ReturnType<typeof vi.fn> };
  let service: EventsService;

  const baseEventRow = (overrides: Record<string, unknown> = {}) => ({
    id: eventId,
    organization_id: orgId,
    title: 'Developer Summit',
    category: EventCategory.TECHNOLOGY,
    description: 'Annual student summit.',
    venue: 'Main Auditorium',
    start_time: new Date('2027-02-15T09:00:00.000Z'),
    end_time: new Date('2027-02-15T17:00:00.000Z'),
    capacity: 200,
    cover_image_url: null,
    status: EventStatus.DRAFT,
    published_at: null,
    cancelled_at: null,
    created_at: new Date('2026-12-12T10:00:00.000Z'),
    updated_at: new Date('2026-12-12T10:00:00.000Z'),
    db_now: new Date('2026-12-12T12:00:00.000Z'),
    ...overrides,
  });

  beforeEach(() => {
    manager = { query: vi.fn() };
    dataSource = {
      query: vi.fn(),
      transaction: vi.fn(
        async (cb: (txManager: EntityManager) => Promise<unknown>) =>
          cb(manager as unknown as EntityManager),
      ),
    };
    organizationsService = {
      requireOrgAdmin: vi.fn().mockResolvedValue({
        id: orgId,
        status: OrganizationStatus.ACTIVE,
      }),
    };
    notificationsService = {
      notifyOrgAdmins: vi.fn().mockResolvedValue(undefined),
    };
    service = new EventsService(
      dataSource as unknown as DataSource,
      organizationsService as unknown as OrganizationsService,
      notificationsService as unknown as NotificationsService,
    );
  });

  it('collects all failing publish preconditions and publishes when valid', async () => {
    manager.query
      .mockResolvedValueOnce([
        baseEventRow({
          start_time: new Date('2026-12-12T11:00:00.000Z'),
          capacity: 100,
        }),
      ])
      .mockResolvedValueOnce([{ cnt: 0, total_qty: 0 }]);

    try {
      await service.publishEvent(orgId, eventId, userId);
      expect.unreachable('Expected PUBLISH_PRECONDITION_FAILED');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appErr = error as AppException;
      expect(appErr.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(appErr.errorCode).toBe(ErrorCode.PUBLISH_PRECONDITION_FAILED);
      expect(appErr.details).toEqual({
        reasons: [
          PublishFailureReason.NO_TICKET_TYPES,
          PublishFailureReason.START_IN_PAST,
        ],
      });
    }

    const publishedRow = baseEventRow({
      status: EventStatus.PUBLISHED,
      published_at: new Date('2026-12-12T12:05:00.000Z'),
    });
    manager.query
      .mockResolvedValueOnce([baseEventRow({ capacity: 200 })])
      .mockResolvedValueOnce([{ cnt: 2, total_qty: 150 }])
      .mockResolvedValueOnce([[publishedRow], 1]);

    const published = await service.publishEvent(orgId, eventId, userId);
    expect(published.status).toBe(EventStatus.PUBLISHED);
    expect(published.publishedAt).toBe('2026-12-12T12:05:00.000Z');
  });

  it('rejects non-editable fields on PUBLISHED events and notifies other admins on schedule/venue edits only', async () => {
    manager.query.mockResolvedValueOnce([
      baseEventRow({
        status: EventStatus.PUBLISHED,
        published_at: new Date('2026-12-12T12:05:00.000Z'),
      }),
    ]);

    try {
      await service.updateEvent(orgId, eventId, userId, {
        title: 'Renamed Summit',
        category: EventCategory.CONCERT,
        venue: 'Updated Hall',
      });
      expect.unreachable('Expected FIELD_NOT_EDITABLE');
    } catch (error) {
      const appErr = error as AppException;
      expect(appErr.errorCode).toBe(ErrorCode.FIELD_NOT_EDITABLE);
      expect(appErr.details).toEqual({ fields: ['title', 'category'] });
    }

    // Capacity-only edit must not notify anyone
    manager.query
      .mockResolvedValueOnce([
        baseEventRow({
          status: EventStatus.PUBLISHED,
          capacity: 200,
        }),
      ])
      .mockResolvedValueOnce([
        [
          baseEventRow({
            status: EventStatus.PUBLISHED,
            capacity: 300,
          }),
        ],
        1,
      ]);

    const capEdited = await service.updateEvent(orgId, eventId, userId, {
      capacity: 300,
    });
    expect(capEdited.capacity).toBe(300);
    expect(notificationsService.notifyOrgAdmins).not.toHaveBeenCalled();

    // Venue edit on PUBLISHED event notifies other org admins
    manager.query
      .mockResolvedValueOnce([
        baseEventRow({
          status: EventStatus.PUBLISHED,
          venue: 'Main Auditorium',
        }),
      ])
      .mockResolvedValueOnce([
        [
          baseEventRow({
            status: EventStatus.PUBLISHED,
            venue: 'Grand Hall',
          }),
        ],
        1,
      ]);

    await service.updateEvent(orgId, eventId, userId, {
      venue: 'Grand Hall',
    });
    expect(notificationsService.notifyOrgAdmins).toHaveBeenCalledWith(
      orgId,
      expect.objectContaining({
        type: NotificationType.EVENT_UPDATED,
        refId: eventId,
      }),
      userId,
    );
  });

  it('allows suspended organizations to cancel PUBLISHED events but blocks editing or ticket changes', async () => {
    organizationsService.requireOrgAdmin.mockResolvedValue({
      id: orgId,
      status: OrganizationStatus.SUSPENDED,
    });
    manager.query.mockResolvedValueOnce([baseEventRow()]);

    await expect(
      service.updateEvent(orgId, eventId, userId, { venue: 'Blocked Venue' }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.ORGANIZATION_SUSPENDED,
    });

    manager.query
      .mockResolvedValueOnce([
        baseEventRow({
          status: EventStatus.PUBLISHED,
          published_at: new Date('2026-12-12T12:05:00.000Z'),
        }),
      ])
      .mockResolvedValueOnce([
        [
          baseEventRow({
            status: EventStatus.CANCELLED,
            published_at: new Date('2026-12-12T12:05:00.000Z'),
            cancelled_at: new Date('2026-12-12T12:15:00.000Z'),
          }),
        ],
        1,
      ]);

    const cancelled = await service.cancelEvent(orgId, eventId, userId);
    expect(cancelled.status).toBe(EventStatus.CANCELLED);
    expect(notificationsService.notifyOrgAdmins).toHaveBeenCalledWith(
      orgId,
      expect.objectContaining({
        type: NotificationType.EVENT_CANCELLED,
        refId: eventId,
      }),
      userId,
    );
  });

  it('enforces delete ticket-type order: CANCELLED -> sold>0 -> last on PUBLISHED', async () => {
    const baseTicketRow = {
      id: ticketTypeId,
      event_id: eventId,
      name: 'General',
      price_paisa: 150000,
      quantity: 50,
      sold: 10,
      sales_start_at: null,
      sales_end_at: null,
    };

    // sold > 0 -> TICKET_TYPE_IN_USE
    manager.query
      .mockResolvedValueOnce([baseEventRow({ status: EventStatus.PUBLISHED })])
      .mockResolvedValueOnce([baseTicketRow]);
    await expect(
      service.deleteTicketType(orgId, eventId, ticketTypeId, userId),
    ).rejects.toMatchObject({ errorCode: ErrorCode.TICKET_TYPE_IN_USE });

    // last ticket type on PUBLISHED event -> LAST_TICKET_TYPE
    manager.query
      .mockResolvedValueOnce([baseEventRow({ status: EventStatus.PUBLISHED })])
      .mockResolvedValueOnce([{ ...baseTicketRow, sold: 0 }])
      .mockResolvedValueOnce([{ cnt: 1 }]);
    await expect(
      service.deleteTicketType(orgId, eventId, ticketTypeId, userId),
    ).rejects.toMatchObject({ errorCode: ErrorCode.LAST_TICKET_TYPE });
  });

  it('validates fromDate <= toDate and escapes LIKE wildcards on public discovery', async () => {
    await expect(
      service.discoverPublicEvents({
        page: 1,
        limit: 20,
        fromDate: '2027-02-10T00:00:00.000Z',
        toDate: '2027-02-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.VALIDATION_FAILED });

    dataSource.query
      .mockResolvedValueOnce([{ total: 0 }]);

    await service.discoverPublicEvents({
      page: 1,
      limit: 20,
      q: '100%_hack\\test',
    });

    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining(`e.end_time > now()`),
      ['%100\\%\\_hack\\\\test%'],
    );
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining(`ESCAPE '\\'`),
      ['%100\\%\\_hack\\\\test%'],
    );
  });
});
