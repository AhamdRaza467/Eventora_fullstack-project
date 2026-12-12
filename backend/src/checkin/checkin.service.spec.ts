import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { type EventsService } from '../events/events.service.js';
import { type NotificationsService } from '../notifications/notifications.service.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { type OrganizationsService } from '../organizations/organizations.service.js';
import { type QrCredentialService } from '../tickets/qr-credential.service.js';
import { TicketStatus } from '../tickets/tickets.enums.js';
import { type TicketsService } from '../tickets/tickets.service.js';
import { UserStatus } from '../users/users.enums.js';
import { type UsersService } from '../users/users.service.js';
import { CheckinScanResult } from './checkin.enums.js';
import { CheckinService } from './checkin.service.js';

describe('CheckinService', () => {
  const orgId = '550e8400-e29b-41d4-a716-446655440000';
  const eventId = '660e8400-e29b-41d4-a716-446655440001';
  const otherEventId = '770e8400-e29b-41d4-a716-446655440002';
  const ticketId = '880e8400-e29b-41d4-a716-446655440003';
  const adminId = '990e8400-e29b-41d4-a716-446655440004';
  const scannerId = 'aa0e8400-e29b-41d4-a716-446655440005';

  let manager: { query: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let ticketsService: {
    tryAtomicCheckIn: ReturnType<typeof vi.fn>;
    getTicketCheckinDiagnostic: ReturnType<typeof vi.fn>;
  };
  let qrCredentialService: { verifyQrValue: ReturnType<typeof vi.fn> };
  let eventsService: { assertEventBelongsToOrg: ReturnType<typeof vi.fn> };
  let organizationsService: { requireOrgAdmin: ReturnType<typeof vi.fn> };
  let usersService: { findByEmail: ReturnType<typeof vi.fn> };
  let notificationsService: { notifyUsers: ReturnType<typeof vi.fn> };
  let service: CheckinService;

  beforeEach(() => {
    manager = { query: vi.fn() };
    dataSource = {
      query: vi.fn(),
      transaction: vi.fn(
        async (cb: (txManager: EntityManager) => Promise<unknown>) =>
          cb(manager as unknown as EntityManager),
      ),
    };
    ticketsService = {
      tryAtomicCheckIn: vi.fn(),
      getTicketCheckinDiagnostic: vi.fn(),
    };
    qrCredentialService = {
      verifyQrValue: vi.fn(),
    };
    eventsService = {
      assertEventBelongsToOrg: vi.fn().mockResolvedValue(undefined),
    };
    organizationsService = {
      requireOrgAdmin: vi.fn().mockResolvedValue({
        id: orgId,
        status: OrganizationStatus.ACTIVE,
      }),
    };
    usersService = {
      findByEmail: vi.fn(),
    };
    notificationsService = {
      notifyUsers: vi.fn().mockResolvedValue(undefined),
    };

    service = new CheckinService(
      dataSource as unknown as DataSource,
      ticketsService as unknown as TicketsService,
      qrCredentialService as unknown as QrCredentialService,
      eventsService as unknown as EventsService,
      organizationsService as unknown as OrganizationsService,
      usersService as unknown as UsersService,
      notificationsService as unknown as NotificationsService,
    );
  });

  it('returns NOT_ASSIGNED before verifying QR or querying tickets when caller has no active assignment', async () => {
    dataSource.query.mockResolvedValueOnce([]);

    const res = await service.scanQr(scannerId, {
      eventId,
      qrValue: 'anything',
    });

    expect(res).toEqual({ result: CheckinScanResult.NOT_ASSIGNED });
    expect(qrCredentialService.verifyQrValue).not.toHaveBeenCalled();
    expect(ticketsService.tryAtomicCheckIn).not.toHaveBeenCalled();
  });

  it('verifies QR HMAC before ticket lookup and returns INVALID without PII on invalid signature', async () => {
    dataSource.query.mockResolvedValueOnce([{ '?column?': 1 }]);
    qrCredentialService.verifyQrValue.mockReturnValueOnce({ valid: false });

    const res = await service.scanQr(scannerId, {
      eventId,
      qrValue: 'bad.sig',
    });

    expect(res).toEqual({ result: CheckinScanResult.INVALID });
    expect(ticketsService.tryAtomicCheckIn).not.toHaveBeenCalled();
    expect(ticketsService.getTicketCheckinDiagnostic).not.toHaveBeenCalled();
  });

  it('returns VALID with attendee details on atomic check-in hit without fallback lookup', async () => {
    const checkedInAt = new Date('2027-01-15T05:10:00.000Z');
    dataSource.query.mockResolvedValueOnce([{ '?column?': 1 }]);
    qrCredentialService.verifyQrValue.mockReturnValueOnce({
      valid: true,
      ticketId,
    });
    ticketsService.tryAtomicCheckIn.mockResolvedValueOnce({
      attendee_name: 'Ali Khan',
      ticket_type_name: 'General Admission',
      purchaser_roll_number: 'BCS-123',
      checked_in_at: checkedInAt,
    });

    const res = await service.scanQr(scannerId, {
      eventId,
      qrValue: `${ticketId}.sig`,
    });

    expect(res).toEqual({
      result: CheckinScanResult.VALID,
      ticket: {
        attendeeName: 'Ali Khan',
        ticketTypeName: 'General Admission',
        purchaserRollNumber: 'BCS-123',
      },
      checkedInAt: checkedInAt.toISOString(),
    });
    expect(ticketsService.getTicketCheckinDiagnostic).not.toHaveBeenCalled();
  });

  it('maps zero-row scan diagnostics cleanly to WRONG_EVENT, ALREADY_USED, and NOT_ELIGIBLE', async () => {
    const usedAt = new Date('2027-01-15T05:00:00.000Z');
    dataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    qrCredentialService.verifyQrValue.mockReturnValue({
      valid: true,
      ticketId,
    });
    ticketsService.tryAtomicCheckIn.mockResolvedValue(null);

    ticketsService.getTicketCheckinDiagnostic.mockResolvedValueOnce({
      status: TicketStatus.ISSUED,
      event_id: otherEventId,
      checked_in_at: null,
      scanner_name: null,
    });
    expect(
      await service.scanQr(scannerId, { eventId, qrValue: `${ticketId}.s` }),
    ).toEqual({ result: CheckinScanResult.WRONG_EVENT });

    ticketsService.getTicketCheckinDiagnostic.mockResolvedValueOnce({
      status: TicketStatus.CHECKED_IN,
      event_id: eventId,
      checked_in_at: usedAt,
      scanner_name: 'Hamza',
    });
    expect(
      await service.scanQr(scannerId, { eventId, qrValue: `${ticketId}.s` }),
    ).toEqual({
      result: CheckinScanResult.ALREADY_USED,
      checkedInAt: usedAt.toISOString(),
      scannerName: 'Hamza',
    });

    ticketsService.getTicketCheckinDiagnostic.mockResolvedValueOnce({
      status: TicketStatus.VOIDED,
      event_id: eventId,
      checked_in_at: null,
      scanner_name: null,
    });
    expect(
      await service.scanQr(scannerId, { eventId, qrValue: `${ticketId}.s` }),
    ).toEqual({ result: CheckinScanResult.NOT_ELIGIBLE });
  });

  it('rejects duplicate active assignment with 409 ALREADY_ASSIGNED and missing/inactive user with 404 USER_NOT_FOUND', async () => {
    manager.query.mockResolvedValueOnce([{ id: eventId, title: 'Summit' }]);
    usersService.findByEmail.mockResolvedValueOnce({
      id: scannerId,
      status: UserStatus.PENDING_VERIFICATION,
    });

    await expect(
      service.assignScanner(orgId, eventId, adminId, {
        email: 'pending@example.com',
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.USER_NOT_FOUND,
    });

    manager.query
      .mockResolvedValueOnce([{ id: eventId, title: 'Summit' }])
      .mockRejectedValueOnce({
        driverError: {
          code: '23505',
          constraint: 'uq_scanner_assignments_active',
        },
      });
    usersService.findByEmail.mockResolvedValueOnce({
      id: scannerId,
      name: 'Scanner One',
      email: 'scanner@example.com',
      status: UserStatus.ACTIVE,
    });

    try {
      await service.assignScanner(orgId, eventId, adminId, {
        email: 'scanner@example.com',
      });
      expect.unreachable('Expected ALREADY_ASSIGNED');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getStatus()).toBe(HttpStatus.CONFLICT);
      expect((error as AppException).errorCode).toBe(ErrorCode.ALREADY_ASSIGNED);
    }
  });

  it('blocks scanner assign and revoke when organization is SUSPENDED with 409 ORGANIZATION_SUSPENDED', async () => {
    organizationsService.requireOrgAdmin.mockResolvedValue({
      id: orgId,
      status: OrganizationStatus.SUSPENDED,
    });

    await expect(
      service.assignScanner(orgId, eventId, adminId, {
        email: 'scanner@example.com',
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.ORGANIZATION_SUSPENDED,
    });

    await expect(
      service.revokeScanner(orgId, eventId, 'aa0e8400-e29b-41d4-a716-446655440099', adminId),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.ORGANIZATION_SUSPENDED,
    });
  });

  it('returns assigned event details by eventId and rejects unassigned/revoked access with 404 ASSIGNMENT_NOT_FOUND', async () => {
    const start = new Date('2027-02-01T09:00:00.000Z');
    const end = new Date('2027-02-01T17:00:00.000Z');
    dataSource.query.mockResolvedValueOnce([
      {
        assignment_id: 'bb0e8400-e29b-41d4-a716-446655440001',
        organization_name: 'Tech Society',
        event_id: eventId,
        event_title: 'Summit',
        venue: 'Main Hall',
        start_time: start,
        end_time: end,
        event_status: 'PUBLISHED',
      },
    ]);

    const details = await service.getMyAssignedEventDetails(scannerId, eventId);
    expect(details).toEqual({
      assignmentId: 'bb0e8400-e29b-41d4-a716-446655440001',
      organizationName: 'Tech Society',
      event: {
        id: eventId,
        title: 'Summit',
        venue: 'Main Hall',
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        status: 'PUBLISHED',
      },
    });

    dataSource.query.mockResolvedValueOnce([]);
    await expect(
      service.getMyAssignedEventDetails(scannerId, otherEventId),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.ASSIGNMENT_NOT_FOUND,
    });
  });
});
