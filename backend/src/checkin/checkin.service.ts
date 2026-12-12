import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import { EventStatus } from '../events/events.enums.js';
import { EventsService } from '../events/events.service.js';
import {
  NotificationRefType,
  NotificationType,
} from '../notifications/notifications.enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { QrCredentialService } from '../tickets/qr-credential.service.js';
import { TicketStatus } from '../tickets/tickets.enums.js';
import { TicketsService } from '../tickets/tickets.service.js';
import { UserStatus } from '../users/users.enums.js';
import { UsersService } from '../users/users.service.js';
import { CheckinScanResult, ScannerAssignmentStatus } from './checkin.enums.js';
import { AssignScannerDto } from './dto/assign-scanner.dto.js';
import {
  RevokeScannerResponseDto,
  ScanQrResponseDto,
  ScannerAssignedEventDto,
  ScannerAssignmentViewDto,
} from './dto/checkin-views.dto.js';
import { ScanQrDto } from './dto/scan-qr.dto.js';

interface AssignedEventRow {
  assignment_id: string;
  organization_name: string;
  event_id: string;
  event_title: string;
  venue: string;
  start_time: Date;
  end_time: Date;
  event_status: EventStatus;
}

interface EventScannerRow {
  id: string;
  status: ScannerAssignmentStatus;
  created_at: Date;
  revoked_at: Date | null;
  user_id: string;
  user_name: string;
  user_email: string;
}

function isUniqueActiveScannerError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const e = error as {
    driverError?: { code?: unknown; constraint?: unknown };
    code?: unknown;
    constraint?: unknown;
  };
  const code = e.driverError?.code ?? e.code;
  const constraint = e.driverError?.constraint ?? e.constraint;
  return code === '23505' && constraint === 'uq_scanner_assignments_active';
}

@Injectable()
export class CheckinService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ticketsService: TicketsService,
    private readonly qrCredentialService: QrCredentialService,
    private readonly eventsService: EventsService,
    private readonly organizationsService: OrganizationsService,
    private readonly usersService: UsersService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async listMyAssignedEvents(
    userId: string,
    query: PaginationQueryDto,
  ): Promise<{ items: ScannerAssignedEventDto[]; meta: PaginationMeta }> {
    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.scanner_assignments sa
        WHERE sa.user_id = $1 AND sa.status = $2`,
      [userId, ScannerAssignmentStatus.ACTIVE],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT sa.id AS assignment_id,
              org.name AS organization_name,
              e.id AS event_id,
              e.title AS event_title,
              e.venue,
              e.start_time,
              e.end_time,
              e.status AS event_status
         FROM public.scanner_assignments sa
         JOIN public.events e ON e.id = sa.event_id
         JOIN public.organizations org ON org.id = e.organization_id
        WHERE sa.user_id = $1 AND sa.status = $2
        ORDER BY e.start_time ASC, sa.created_at DESC
        LIMIT $3 OFFSET $4`,
      [userId, ScannerAssignmentStatus.ACTIVE, limit, offset],
    )) as AssignedEventRow[];

    return {
      items: rows.map((row) => ({
        assignmentId: row.assignment_id,
        organizationName: row.organization_name,
        event: {
          id: row.event_id,
          title: row.event_title,
          venue: row.venue,
          startTime: row.start_time.toISOString(),
          endTime: row.end_time.toISOString(),
          status: row.event_status,
        },
      })),
      meta: { page, limit, total },
    };
  }

  async getMyAssignedEventDetails(
    userId: string,
    eventId: string,
  ): Promise<ScannerAssignedEventDto> {
    const rows = (await this.dataSource.query(
      `SELECT sa.id AS assignment_id,
              org.name AS organization_name,
              e.id AS event_id,
              e.title AS event_title,
              e.venue,
              e.start_time,
              e.end_time,
              e.status AS event_status
         FROM public.scanner_assignments sa
         JOIN public.events e ON e.id = sa.event_id
         JOIN public.organizations org ON org.id = e.organization_id
        WHERE sa.user_id = $1
          AND sa.event_id = $2
          AND sa.status = $3
        LIMIT 1`,
      [userId, eventId, ScannerAssignmentStatus.ACTIVE],
    )) as AssignedEventRow[];

    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ASSIGNMENT_NOT_FOUND,
        'Assigned event not found.',
      );
    }

    return {
      assignmentId: row.assignment_id,
      organizationName: row.organization_name,
      event: {
        id: row.event_id,
        title: row.event_title,
        venue: row.venue,
        startTime: row.start_time.toISOString(),
        endTime: row.end_time.toISOString(),
        status: row.event_status,
      },
    };
  }

  async listEventScanners(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    query: PaginationQueryDto,
  ): Promise<{ items: ScannerAssignmentViewDto[]; meta: PaginationMeta }> {
    await this.organizationsService.requireOrgAdmin(organizationId, callerUserId);
    await this.eventsService.assertEventBelongsToOrg(organizationId, eventId);

    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.scanner_assignments
        WHERE event_id = $1`,
      [eventId],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT sa.id,
              sa.status,
              sa.created_at,
              sa.revoked_at,
              u.id AS user_id,
              u.name AS user_name,
              u.email AS user_email
         FROM public.scanner_assignments sa
         JOIN public.users u ON u.id = sa.user_id
        WHERE sa.event_id = $1
        ORDER BY sa.created_at DESC, sa.id DESC
        LIMIT $2 OFFSET $3`,
      [eventId, limit, offset],
    )) as EventScannerRow[];

    return {
      items: rows.map((row) => ({
        id: row.id,
        user: {
          id: row.user_id,
          name: row.user_name,
          email: row.user_email,
        },
        status: row.status,
        createdAt: row.created_at.toISOString(),
        revokedAt: row.revoked_at ? row.revoked_at.toISOString() : null,
      })),
      meta: { page, limit, total },
    };
  }

  async assignScanner(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    dto: AssignScannerDto,
  ): Promise<ScannerAssignmentViewDto> {
    let createdAssignment: {
      view: ScannerAssignmentViewDto;
      eventTitle: string;
    };

    try {
      createdAssignment = await this.dataSource.transaction(async (manager) => {
        const org = await this.organizationsService.requireOrgAdmin(
          organizationId,
          callerUserId,
          manager,
        );
        if (org.status !== OrganizationStatus.ACTIVE) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.ORGANIZATION_SUSPENDED,
            'Scanner assignments cannot be modified while the organization is suspended.',
          );
        }

        const eventRows = (await manager.query(
          `SELECT id, title
             FROM public.events
            WHERE id = $1 AND organization_id = $2`,
          [eventId, organizationId],
        )) as Array<{ id: string; title: string }>;

        const eventRow = eventRows[0];
        if (!eventRow) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.EVENT_NOT_FOUND,
            'Event not found.',
          );
        }

        const targetUser = await this.usersService.findByEmail(
          dto.email,
          manager,
        );
        if (!targetUser || targetUser.status !== UserStatus.ACTIVE) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.USER_NOT_FOUND,
            'No active registered user was found with that email address.',
          );
        }

        const insertedRows = (await manager.query(
          `INSERT INTO public.scanner_assignments (event_id, user_id, status)
           VALUES ($1, $2, $3)
           RETURNING id, status, created_at, revoked_at`,
          [eventId, targetUser.id, ScannerAssignmentStatus.ACTIVE],
        )) as Array<{
          id: string;
          status: ScannerAssignmentStatus;
          created_at: Date;
          revoked_at: Date | null;
        }>;

        const inserted = insertedRows[0];
        if (!inserted) {
          throw new Error('Failed to create scanner assignment.');
        }

        return {
          eventTitle: eventRow.title,
          view: {
            id: inserted.id,
            user: {
              id: targetUser.id,
              name: targetUser.name,
              email: targetUser.email,
            },
            status: inserted.status,
            createdAt: inserted.created_at.toISOString(),
            revokedAt: inserted.revoked_at
              ? inserted.revoked_at.toISOString()
              : null,
          },
        };
      });
    } catch (error) {
      if (isUniqueActiveScannerError(error)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.ALREADY_ASSIGNED,
          'This user already has an active scanner assignment for this event.',
        );
      }
      throw error;
    }

    await this.notificationsService.notifyUsers([createdAssignment.view.user.id], {
      type: NotificationType.SCANNER_ASSIGNED,
      title: `Assigned as scanner: ${createdAssignment.eventTitle}`,
      body: `You were assigned as a ticket scanner for "${createdAssignment.eventTitle}".`,
      refType: NotificationRefType.EVENT,
      refId: eventId,
    });

    return createdAssignment.view;
  }

  async revokeScanner(
    organizationId: string,
    eventId: string,
    assignmentId: string,
    callerUserId: string,
  ): Promise<RevokeScannerResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      const org = await this.organizationsService.requireOrgAdmin(
        organizationId,
        callerUserId,
        manager,
      );
      if (org.status !== OrganizationStatus.ACTIVE) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.ORGANIZATION_SUSPENDED,
          'Scanner assignments cannot be modified while the organization is suspended.',
        );
      }
      await this.eventsService.assertEventBelongsToOrg(
        organizationId,
        eventId,
        manager,
      );

      const existingRows = (await manager.query(
        `SELECT id, status
           FROM public.scanner_assignments
          WHERE id = $1 AND event_id = $2
          FOR UPDATE`,
        [assignmentId, eventId],
      )) as Array<{ id: string; status: ScannerAssignmentStatus }>;

      const existing = existingRows[0];
      if (!existing) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.ASSIGNMENT_NOT_FOUND,
          'Scanner assignment not found.',
        );
      }

      if (existing.status === ScannerAssignmentStatus.REVOKED) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          'This scanner assignment has already been revoked.',
        );
      }

      const [updatedRows] = (await manager.query(
        `UPDATE public.scanner_assignments
            SET status = $1,
                revoked_at = now()
          WHERE id = $2 AND event_id = $3 AND status = $4
          RETURNING id, status, revoked_at`,
        [
          ScannerAssignmentStatus.REVOKED,
          assignmentId,
          eventId,
          ScannerAssignmentStatus.ACTIVE,
        ],
      )) as [
        Array<{
          id: string;
          status: ScannerAssignmentStatus;
          revoked_at: Date;
        }>,
        number,
      ];

      const updated = updatedRows[0];
      if (!updated) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          'Scanner assignment could not be revoked.',
        );
      }

      return {
        id: updated.id,
        status: updated.status,
        revokedAt: updated.revoked_at.toISOString(),
      };
    });
  }

  /**
   * Executes online QR scan verification in exact documented order (04-api §13.5,
   * 02 F6, 02 §8.4): active scanner assignment check -> timing-safe HMAC check
   * before ticket table lookup -> single atomic conditional UPDATE -> one read
   * only if 0 rows matched.
   */
  async scanQr(
    scannerUserId: string,
    dto: ScanQrDto,
  ): Promise<ScanQrResponseDto> {
    const assignmentRows = (await this.dataSource.query(
      `SELECT 1
         FROM public.scanner_assignments
        WHERE event_id = $1 AND user_id = $2 AND status = $3`,
      [dto.eventId, scannerUserId, ScannerAssignmentStatus.ACTIVE],
    )) as Array<Record<string, unknown>>;

    if (assignmentRows.length === 0) {
      return { result: CheckinScanResult.NOT_ASSIGNED };
    }

    const verification = this.qrCredentialService.verifyQrValue(dto.qrValue);
    if (!verification.valid || !verification.ticketId) {
      return { result: CheckinScanResult.INVALID };
    }

    const hit = await this.ticketsService.tryAtomicCheckIn(
      verification.ticketId,
      dto.eventId,
      scannerUserId,
    );

    if (hit) {
      return {
        result: CheckinScanResult.VALID,
        ticket: {
          attendeeName: hit.attendee_name,
          ticketTypeName: hit.ticket_type_name,
          purchaserRollNumber: hit.purchaser_roll_number,
        },
        checkedInAt: hit.checked_in_at.toISOString(),
      };
    }

    const diagnostic = await this.ticketsService.getTicketCheckinDiagnostic(
      verification.ticketId,
    );

    if (!diagnostic) {
      return { result: CheckinScanResult.INVALID };
    }

    if (diagnostic.event_id !== dto.eventId) {
      return { result: CheckinScanResult.WRONG_EVENT };
    }

    if (diagnostic.status === TicketStatus.CHECKED_IN && diagnostic.checked_in_at) {
      return {
        result: CheckinScanResult.ALREADY_USED,
        checkedInAt: diagnostic.checked_in_at.toISOString(),
        scannerName: diagnostic.scanner_name ?? 'Scanner',
      };
    }

    return { result: CheckinScanResult.NOT_ELIGIBLE };
  }
}
