import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import { type OrganizationEventViewDto } from '../events/dto/event-views.dto.js';
import { EventStatus } from '../events/events.enums.js';
import { EventsService } from '../events/events.service.js';
import {
  NotificationRefType,
  NotificationType,
} from '../notifications/notifications.enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ListTicketsQueryDto } from './dto/list-tickets-query.dto.js';
import { TicketDto } from './dto/ticket-views.dto.js';
import { QrCredentialService } from './qr-credential.service.js';
import { TicketStatus } from './tickets.enums.js';

export interface AtomicCheckInSuccessRow {
  attendee_name: string;
  ticket_type_name: string;
  purchaser_roll_number: string | null;
  checked_in_at: Date;
}

export interface TicketCheckinDiagnosticRow {
  status: TicketStatus;
  event_id: string;
  checked_in_at: Date | null;
  scanner_name: string | null;
}

interface TicketRow {
  id: string;
  order_id: string;
  event_id: string;
  event_title: string;
  event_start_time: Date;
  event_end_time: Date;
  venue: string;
  event_status: EventStatus;
  ticket_type_name: string;
  attendee_name: string;
  status: TicketStatus;
  checked_in_at: Date | null;
  created_at: Date;
}

@Injectable()
export class TicketsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly qrCredentialService: QrCredentialService,
    private readonly eventsService: EventsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private toTicketDto(row: TicketRow): TicketDto {
    const qrValue =
      row.status === TicketStatus.ISSUED
        ? this.qrCredentialService.signTicketId(row.id)
        : null;

    return {
      id: row.id,
      orderId: row.order_id,
      eventId: row.event_id,
      eventTitle: row.event_title,
      eventStartTime: row.event_start_time.toISOString(),
      eventEndTime: row.event_end_time.toISOString(),
      venue: row.venue,
      eventStatus: row.event_status,
      ticketTypeName: row.ticket_type_name,
      attendeeName: row.attendee_name,
      status: row.status,
      qrValue,
      checkedInAt: row.checked_in_at ? row.checked_in_at.toISOString() : null,
      createdAt: row.created_at.toISOString(),
    };
  }

  /**
   * Issues one immutable ticket per order attendee row inside the orchestrator's
   * transaction. Idempotent on `(order_item_id, seq_no)`.
   */
  async issueTicketsForOrder(
    orderId: string,
    manager: EntityManager,
  ): Promise<number> {
    const rows = (await manager.query(
      `INSERT INTO public.tickets (
         order_item_id, seq_no, event_id, ticket_type_id, purchaser_id, attendee_name
       )
       SELECT oa.order_item_id,
              oa.seq_no,
              oi.event_id,
              oi.ticket_type_id,
              o.user_id,
              oa.attendee_name
         FROM public.order_attendees oa
         JOIN public.order_items oi ON oi.id = oa.order_item_id
         JOIN public.orders o ON o.id = oi.order_id
        WHERE oi.order_id = $1
       ON CONFLICT (order_item_id, seq_no) DO NOTHING
       RETURNING id`,
      [orderId],
    )) as Array<{ id: string }>;

    return rows.length;
  }

  async listTicketsForOrder(
    orderId: string,
    manager?: EntityManager,
  ): Promise<TicketDto[]> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `SELECT t.id,
              oi.order_id,
              t.event_id,
              e.title AS event_title,
              e.start_time AS event_start_time,
              e.end_time AS event_end_time,
              e.venue,
              e.status AS event_status,
              tt.name AS ticket_type_name,
              t.attendee_name,
              t.status,
              t.checked_in_at,
              t.created_at
         FROM public.tickets t
         JOIN public.order_items oi ON oi.id = t.order_item_id
         JOIN public.events e ON e.id = t.event_id
         JOIN public.ticket_types tt ON tt.id = t.ticket_type_id
        WHERE oi.order_id = $1
        ORDER BY t.seq_no ASC`,
      [orderId],
    )) as TicketRow[];

    return rows.map((row) => this.toTicketDto(row));
  }

  async listMyTickets(
    purchaserId: string,
    query: ListTicketsQueryDto,
  ): Promise<{ items: TicketDto[]; meta: PaginationMeta }> {
    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const conditions: string[] = ['t.purchaser_id = $1'];
    const params: unknown[] = [purchaserId];

    if (query.status) {
      params.push(query.status);
      conditions.push(`t.status = $${params.length}`);
    }
    if (query.eventId) {
      params.push(query.eventId);
      conditions.push(`t.event_id = $${params.length}`);
    }

    const whereSql = conditions.join(' AND ');

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.tickets t
        WHERE ${whereSql}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT t.id,
              oi.order_id,
              t.event_id,
              e.title AS event_title,
              e.start_time AS event_start_time,
              e.end_time AS event_end_time,
              e.venue,
              e.status AS event_status,
              tt.name AS ticket_type_name,
              t.attendee_name,
              t.status,
              t.checked_in_at,
              t.created_at
         FROM public.tickets t
         JOIN public.order_items oi ON oi.id = t.order_item_id
         JOIN public.events e ON e.id = t.event_id
         JOIN public.ticket_types tt ON tt.id = t.ticket_type_id
        WHERE ${whereSql}
        ORDER BY t.created_at DESC, t.seq_no ASC, t.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    )) as TicketRow[];

    return {
      items: rows.map((row) => this.toTicketDto(row)),
      meta: { page, limit, total },
    };
  }

  async getMyTicket(purchaserId: string, ticketId: string): Promise<TicketDto> {
    const rows = (await this.dataSource.query(
      `SELECT t.id,
              oi.order_id,
              t.event_id,
              e.title AS event_title,
              e.start_time AS event_start_time,
              e.end_time AS event_end_time,
              e.venue,
              e.status AS event_status,
              tt.name AS ticket_type_name,
              t.attendee_name,
              t.status,
              t.checked_in_at,
              t.created_at
         FROM public.tickets t
         JOIN public.order_items oi ON oi.id = t.order_item_id
         JOIN public.events e ON e.id = t.event_id
         JOIN public.ticket_types tt ON tt.id = t.ticket_type_id
        WHERE t.id = $1 AND t.purchaser_id = $2`,
      [ticketId, purchaserId],
    )) as TicketRow[];

    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.TICKET_NOT_FOUND,
        'Ticket not found.',
      );
    }

    return this.toTicketDto(row);
  }

  /**
   * Cancels a PUBLISHED event and voids all ISSUED tickets in a single
   * transaction while preserving CHECKED_IN tickets (02 F7).
   */
  async cancelEventWithVoiding(
    organizationId: string,
    eventId: string,
    callerUserId: string,
  ): Promise<OrganizationEventViewDto> {
    const { cancelledView, purchaserIds } = await this.dataSource.transaction(
      async (manager) => {
        const cancelledEvent = await this.eventsService.cancelEvent(
          organizationId,
          eventId,
          callerUserId,
          manager,
        );

        // Capture distinct active ticket holders while holding the event FOR UPDATE lock.
        const purchaserRows = (await manager.query(
          `SELECT DISTINCT purchaser_id
             FROM public.tickets
            WHERE event_id = $1 AND status IN ('ISSUED', 'CHECKED_IN')`,
          [eventId],
        )) as Array<{ purchaser_id: string }>;

        await manager.query(
          `UPDATE public.tickets
              SET status = $1,
                  voided_at = now()
            WHERE event_id = $2 AND status = $3`,
          [TicketStatus.VOIDED, eventId, TicketStatus.ISSUED],
        );

        return {
          cancelledView: cancelledEvent,
          purchaserIds: purchaserRows.map((row) => row.purchaser_id),
        };
      },
    );

    if (purchaserIds.length > 0) {
      await this.notificationsService.notifyUsers(purchaserIds, {
        type: NotificationType.EVENT_CANCELLED,
        title: `Event cancelled: ${cancelledView.title}`,
        body: `"${cancelledView.title}" was cancelled by the organizer. Any un-scanned tickets are voided; contact the organizer regarding manual refunds.`,
        refType: NotificationRefType.EVENT,
        refId: cancelledView.id,
      });
    }

    await this.notificationsService.notifyOrgAdmins(
      organizationId,
      {
        type: NotificationType.EVENT_CANCELLED,
        title: `Event cancelled: ${cancelledView.title}`,
        body: `"${cancelledView.title}" has been cancelled and issued tickets voided.`,
        refType: NotificationRefType.EVENT,
        refId: cancelledView.id,
      },
      callerUserId,
    );

    return cancelledView;
  }

  /**
   * Executes the single atomic check-in UPDATE with event status, active scan
   * window (`[start_time - 2h, end_time]`), event binding, and `ISSUED` ticket
   * condition inside PostgreSQL (02 §8.4).
   */
  async tryAtomicCheckIn(
    ticketId: string,
    eventId: string,
    scannerUserId: string,
  ): Promise<AtomicCheckInSuccessRow | null> {
    const rows = (await this.dataSource.query(
      `WITH hit AS (
         UPDATE public.tickets t
            SET status = 'CHECKED_IN',
                checked_in_at = now(),
                checked_in_by = $3
           FROM public.events e
          WHERE t.id = $1
            AND t.event_id = $2
            AND t.status = 'ISSUED'
            AND e.id = t.event_id
            AND e.status = 'PUBLISHED'
            AND now() >= e.start_time - interval '2 hours'
            AND now() <= e.end_time
          RETURNING t.attendee_name, t.ticket_type_id, t.purchaser_id, t.checked_in_at
       )
       SELECT hit.attendee_name,
              tt.name AS ticket_type_name,
              u.roll_number AS purchaser_roll_number,
              hit.checked_in_at
         FROM hit
         JOIN public.ticket_types tt ON tt.id = hit.ticket_type_id
         JOIN public.users u ON u.id = hit.purchaser_id`,
      [ticketId, eventId, scannerUserId],
    )) as AtomicCheckInSuccessRow[];

    return rows[0] ?? null;
  }

  async getTicketCheckinDiagnostic(
    ticketId: string,
  ): Promise<TicketCheckinDiagnosticRow | null> {
    const rows = (await this.dataSource.query(
      `SELECT t.status,
              t.event_id,
              t.checked_in_at,
              s.name AS scanner_name
         FROM public.tickets t
         LEFT JOIN public.users s ON s.id = t.checked_in_by
        WHERE t.id = $1`,
      [ticketId],
    )) as TicketCheckinDiagnosticRow[];

    return rows[0] ?? null;
  }
}
