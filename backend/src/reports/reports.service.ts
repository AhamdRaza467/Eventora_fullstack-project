import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import { EventsService } from '../events/events.service.js';
import { OrderStatus } from '../orders/orders.enums.js';
import { TicketStatus } from '../tickets/tickets.enums.js';
import {
  EventBuyerItemDto,
  EventStatsDto,
  OrganizationStatsDto,
} from './dto/report-views.dto.js';

interface BuyerRow {
  ticket_id: string;
  attendee_name: string;
  ticket_type_name: string;
  purchaser_name: string;
  status: TicketStatus;
}

interface TicketTypeStatRow {
  ticket_type_id: string;
  name: string;
  quantity: number;
  sold: number;
}

interface AttendanceRow {
  checked_in: number;
  valid_tickets: number;
}

function computeAttendanceRate(checkedIn: number, validTickets: number): number {
  if (validTickets <= 0) {
    return 0;
  }
  return Math.round((checkedIn / validTickets) * 10000) / 100;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly eventsService: EventsService,
  ) {}

  async listEventBuyers(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    query: PaginationQueryDto,
  ): Promise<{ items: EventBuyerItemDto[]; meta: PaginationMeta }> {
    await this.eventsService.verifyOrgAdminMembership(
      organizationId,
      callerUserId,
    );
    await this.eventsService.assertEventBelongsToOrg(organizationId, eventId);

    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.tickets t
         JOIN public.events e ON e.id = t.event_id
        WHERE t.event_id = $1 AND e.organization_id = $2`,
      [eventId, organizationId],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT t.id AS ticket_id,
              t.attendee_name,
              tt.name AS ticket_type_name,
              u.name AS purchaser_name,
              t.status
         FROM public.tickets t
         JOIN public.events e ON e.id = t.event_id
         JOIN public.ticket_types tt ON tt.id = t.ticket_type_id
         JOIN public.users u ON u.id = t.purchaser_id
        WHERE t.event_id = $1 AND e.organization_id = $2
        ORDER BY t.attendee_name ASC, t.id ASC
        LIMIT $3 OFFSET $4`,
      [eventId, organizationId, limit, offset],
    )) as BuyerRow[];

    return {
      items: rows.map((row) => ({
        ticketId: row.ticket_id,
        attendeeName: row.attendee_name,
        ticketTypeName: row.ticket_type_name,
        purchaserName: row.purchaser_name,
        status: row.status,
      })),
      meta: { page, limit, total },
    };
  }

  async getEventStats(
    organizationId: string,
    eventId: string,
    callerUserId: string,
  ): Promise<EventStatsDto> {
    await this.eventsService.verifyOrgAdminMembership(
      organizationId,
      callerUserId,
    );
    await this.eventsService.assertEventBelongsToOrg(organizationId, eventId);

    const revenueRows = (await this.dataSource.query(
      `SELECT COALESCE(SUM(o.total_amount_paisa), 0)::bigint AS revenue_paisa
         FROM public.orders o
         JOIN public.events e ON e.id = o.event_id
        WHERE o.event_id = $1 AND e.organization_id = $2 AND o.status = $3`,
      [eventId, organizationId, OrderStatus.PAID],
    )) as Array<{ revenue_paisa: string | number }>;

    const typeRows = (await this.dataSource.query(
      `SELECT tt.id AS ticket_type_id, tt.name, tt.quantity, tt.sold
         FROM public.ticket_types tt
         JOIN public.events e ON e.id = tt.event_id
        WHERE tt.event_id = $1 AND e.organization_id = $2
        ORDER BY tt.created_at ASC, tt.id ASC`,
      [eventId, organizationId],
    )) as TicketTypeStatRow[];

    const attendanceRows = (await this.dataSource.query(
      `SELECT count(*) FILTER (WHERE t.status = $3)::int AS checked_in,
              count(*) FILTER (WHERE t.status IN ($3, $4))::int AS valid_tickets
         FROM public.tickets t
         JOIN public.events e ON e.id = t.event_id
        WHERE t.event_id = $1 AND e.organization_id = $2`,
      [
        eventId,
        organizationId,
        TicketStatus.CHECKED_IN,
        TicketStatus.ISSUED,
      ],
    )) as AttendanceRow[];

    const revenuePaisa = Number(revenueRows[0]?.revenue_paisa ?? 0);
    const ticketsSold = typeRows.reduce((sum, item) => sum + item.sold, 0);
    const checkedIn = attendanceRows[0]?.checked_in ?? 0;
    const validTickets = attendanceRows[0]?.valid_tickets ?? 0;

    return {
      currency: 'PKR',
      revenuePaisa,
      ticketsSold,
      checkedIn,
      validTickets,
      attendanceRate: computeAttendanceRate(checkedIn, validTickets),
      byTicketType: typeRows.map((row) => ({
        ticketTypeId: row.ticket_type_id,
        name: row.name,
        quantity: row.quantity,
        sold: row.sold,
      })),
    };
  }

  async getOrganizationStats(
    organizationId: string,
    callerUserId: string,
  ): Promise<OrganizationStatsDto> {
    await this.eventsService.verifyOrgAdminMembership(
      organizationId,
      callerUserId,
    );

    const eventCountRows = (await this.dataSource.query(
      `SELECT count(*)::int AS events_count
         FROM public.events
        WHERE organization_id = $1`,
      [organizationId],
    )) as Array<{ events_count: number }>;

    const revenueRows = (await this.dataSource.query(
      `SELECT COALESCE(SUM(o.total_amount_paisa), 0)::bigint AS revenue_paisa
         FROM public.orders o
         JOIN public.events e ON e.id = o.event_id
        WHERE e.organization_id = $1 AND o.status = $2`,
      [organizationId, OrderStatus.PAID],
    )) as Array<{ revenue_paisa: string | number }>;

    const soldRows = (await this.dataSource.query(
      `SELECT COALESCE(SUM(tt.sold), 0)::bigint AS tickets_sold
         FROM public.ticket_types tt
         JOIN public.events e ON e.id = tt.event_id
        WHERE e.organization_id = $1`,
      [organizationId],
    )) as Array<{ tickets_sold: string | number }>;

    const attendanceRows = (await this.dataSource.query(
      `SELECT count(*) FILTER (WHERE t.status = $2)::int AS checked_in,
              count(*) FILTER (WHERE t.status IN ($2, $3))::int AS valid_tickets
         FROM public.tickets t
         JOIN public.events e ON e.id = t.event_id
        WHERE e.organization_id = $1`,
      [organizationId, TicketStatus.CHECKED_IN, TicketStatus.ISSUED],
    )) as AttendanceRow[];

    const checkedIn = attendanceRows[0]?.checked_in ?? 0;
    const validTickets = attendanceRows[0]?.valid_tickets ?? 0;

    return {
      currency: 'PKR',
      eventsCount: eventCountRows[0]?.events_count ?? 0,
      revenuePaisa: Number(revenueRows[0]?.revenue_paisa ?? 0),
      ticketsSold: Number(soldRows[0]?.tickets_sold ?? 0),
      checkedIn,
      validTickets,
      attendanceRate: computeAttendanceRate(checkedIn, validTickets),
    };
  }
}
