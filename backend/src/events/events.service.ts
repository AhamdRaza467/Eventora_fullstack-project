import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import {
  NotificationRefType,
  NotificationType,
} from '../notifications/notifications.enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { CreateTicketTypeDto } from './dto/create-ticket-type.dto.js';
import { DiscoverEventsQueryDto } from './dto/discover-events-query.dto.js';
import {
  EventSuccessDto,
  OrganizationEventDetailDto,
  OrganizationEventViewDto,
  OrganizationTicketTypeDto,
  PublicEventDetailDto,
  PublicEventListItemDto,
  PublicTicketTypeDto,
} from './dto/event-views.dto.js';
import { OrgEventsQueryDto } from './dto/org-events-query.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { UpdateTicketTypeDto } from './dto/update-ticket-type.dto.js';
import {
  EventCategory,
  EventStatus,
  PublishFailureReason,
} from './events.enums.js';

interface EventRow {
  id: string;
  organization_id: string;
  title: string;
  category: EventCategory;
  description: string;
  venue: string;
  start_time: Date;
  end_time: Date;
  capacity: number;
  cover_image_url: string | null;
  status: EventStatus;
  published_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  db_now?: Date;
}

interface TicketTypeRow {
  id: string;
  event_id: string;
  name: string;
  price_paisa: number;
  quantity: number;
  sold: number;
  sales_start_at: Date | null;
  sales_end_at: Date | null;
}

interface PublicEventListRow {
  id: string;
  title: string;
  category: EventCategory;
  start_time: Date;
  end_time: Date;
  venue: string;
  cover_image_url: string | null;
  from_price_paisa: number;
  org_id: string;
  org_name: string;
  org_slug: string;
}

interface PublicEventDetailRow extends PublicEventListRow {
  description: string;
  capacity: number;
}

const PUBLISHED_DISALLOWED_FIELDS = [
  'title',
  'category',
  'description',
  'coverImageUrl',
] as const;

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

function getDriverErrorCodeAndConstraint(error: unknown): {
  code?: string;
  constraint?: string;
} {
  if (typeof error !== 'object' || error === null) {
    return {};
  }
  const e = error as {
    driverError?: { code?: unknown; constraint?: unknown };
    code?: unknown;
    constraint?: unknown;
  };
  const code = e.driverError?.code ?? e.code;
  const constraint = e.driverError?.constraint ?? e.constraint;
  return {
    code: typeof code === 'string' ? code : undefined,
    constraint: typeof constraint === 'string' ? constraint : undefined,
  };
}

function assertValidTimeRange(
  start: Date,
  end: Date,
  endField: string,
  message: string,
): void {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed.',
      { fields: { [endField]: ['Invalid timestamp format.'] } },
    );
  }
  if (end.getTime() <= start.getTime()) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed.',
      { fields: { [endField]: [message] } },
    );
  }
}

function assertValidSalesWindow(start: Date | null, end: Date | null): void {
  if (start && Number.isNaN(start.getTime())) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed.',
      { fields: { salesStartAt: ['Invalid timestamp format.'] } },
    );
  }
  if (end && Number.isNaN(end.getTime())) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed.',
      { fields: { salesEndAt: ['Invalid timestamp format.'] } },
    );
  }
  if (start && end && end.getTime() <= start.getTime()) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed.',
      {
        fields: {
          salesEndAt: ['salesEndAt must be later than salesStartAt.'],
        },
      },
    );
  }
}

function hasAnyDefinedField(dto: object): boolean {
  return Object.values(dto).some((value) => value !== undefined);
}

function toOrgEventView(row: EventRow): OrganizationEventViewDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    title: row.title,
    category: row.category,
    description: row.description,
    venue: row.venue,
    startTime: row.start_time.toISOString(),
    endTime: row.end_time.toISOString(),
    capacity: row.capacity,
    coverImageUrl: row.cover_image_url,
    status: row.status,
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
    cancelledAt: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toOrgTicketTypeDto(row: TicketTypeRow): OrganizationTicketTypeDto {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    pricePaisa: row.price_paisa,
    currency: 'PKR',
    quantity: row.quantity,
    sold: row.sold,
    available: Math.max(0, row.quantity - row.sold),
    salesStartAt: row.sales_start_at ? row.sales_start_at.toISOString() : null,
    salesEndAt: row.sales_end_at ? row.sales_end_at.toISOString() : null,
  };
}

function toPublicTicketTypeDto(row: TicketTypeRow): PublicTicketTypeDto {
  return {
    id: row.id,
    name: row.name,
    pricePaisa: row.price_paisa,
    currency: 'PKR',
    available: Math.max(0, row.quantity - row.sold),
    salesStartAt: row.sales_start_at ? row.sales_start_at.toISOString() : null,
    salesEndAt: row.sales_end_at ? row.sales_end_at.toISOString() : null,
  };
}

function toPublicEventListItem(
  row: PublicEventListRow,
): PublicEventListItemDto {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    startTime: row.start_time.toISOString(),
    endTime: row.end_time.toISOString(),
    venue: row.venue,
    coverImageUrl: row.cover_image_url,
    fromPricePaisa: row.from_price_paisa,
    organization: {
      id: row.org_id,
      name: row.org_name,
      slug: row.org_slug,
    },
  };
}

export interface CheckoutContext {
  eventId: string;
  eventTitle: string;
  eventStartTime: Date;
  eventEndTime: Date;
  eventVenue: string;
  eventStatus: EventStatus;
  orgStatus: OrganizationStatus;
  ticketTypeId: string | null;
  ticketTypeName: string | null;
  pricePaisa: number | null;
  available: number | null;
  salesStartAt: Date | null;
  salesEndAt: Date | null;
  dbNow: Date;
}

const EVENT_RETURNING_COLUMNS = `
  id, organization_id, title, category, description, venue,
  start_time, end_time, capacity, cover_image_url, status,
  published_at, cancelled_at, created_at, updated_at
`;

@Injectable()
export class EventsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly organizationsService: OrganizationsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async discoverPublicEvents(
    query: DiscoverEventsQueryDto,
  ): Promise<{ items: PublicEventListItemDto[]; meta: PaginationMeta }> {
    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    if (query.fromDate && query.toDate) {
      const from = new Date(query.fromDate);
      const to = new Date(query.toDate);
      if (from.getTime() > to.getTime()) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Validation failed.',
          {
            fields: {
              fromDate: ['fromDate must not be later than toDate.'],
            },
          },
        );
      }
    }

    const conditions: string[] = [`e.status = 'PUBLISHED'`];
    const params: unknown[] = [];

    if (!query.fromDate && !query.toDate) {
      conditions.push(`e.end_time > now()`);
    }
    if (query.q) {
      params.push(`%${escapeLikePattern(query.q)}%`);
      conditions.push(`e.title ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (query.category) {
      params.push(query.category);
      conditions.push(`e.category = $${params.length}`);
    }
    if (query.fromDate) {
      params.push(new Date(query.fromDate));
      conditions.push(`e.start_time >= $${params.length}`);
    }
    if (query.toDate) {
      params.push(new Date(query.toDate));
      conditions.push(`e.start_time < $${params.length}`);
    }

    const whereSql = conditions.join(' AND ');

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.events e
        WHERE ${whereSql}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const listParams = [...params, limit, offset];
    const rows = (await this.dataSource.query(
      `SELECT e.id, e.title, e.category, e.start_time, e.end_time,
              e.venue, e.cover_image_url,
              COALESCE(
                (SELECT MIN(tt.price_paisa)::int
                   FROM public.ticket_types tt
                  WHERE tt.event_id = e.id),
                0
              ) AS from_price_paisa,
              o.id AS org_id, o.name AS org_name, o.slug AS org_slug
         FROM public.events e
         JOIN public.organizations o ON o.id = e.organization_id
        WHERE ${whereSql}
        ORDER BY e.start_time ASC, e.id ASC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams,
    )) as PublicEventListRow[];

    return {
      items: rows.map(toPublicEventListItem),
      meta: { page, limit, total },
    };
  }

  async getPublicEventDetails(eventId: string): Promise<PublicEventDetailDto> {
    const rows = (await this.dataSource.query(
      `SELECT e.id, e.title, e.category, e.description, e.venue,
              e.start_time, e.end_time, e.capacity, e.cover_image_url,
              COALESCE(
                (SELECT MIN(tt.price_paisa)::int
                   FROM public.ticket_types tt
                  WHERE tt.event_id = e.id),
                0
              ) AS from_price_paisa,
              o.id AS org_id, o.name AS org_name, o.slug AS org_slug
         FROM public.events e
         JOIN public.organizations o ON o.id = e.organization_id
        WHERE e.id = $1 AND e.status = 'PUBLISHED'`,
      [eventId],
    )) as PublicEventDetailRow[];

    const event = rows[0];
    if (!event) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.EVENT_NOT_FOUND,
        'Event not found.',
      );
    }

    const ticketRows = (await this.dataSource.query(
      `SELECT id, event_id, name, price_paisa, quantity, sold, sales_start_at, sales_end_at
         FROM public.ticket_types
        WHERE event_id = $1
        ORDER BY price_paisa ASC, created_at ASC, id ASC`,
      [eventId],
    )) as TicketTypeRow[];

    const listItem = toPublicEventListItem(event);
    return {
      id: listItem.id,
      title: listItem.title,
      category: listItem.category,
      startTime: listItem.startTime,
      endTime: listItem.endTime,
      venue: listItem.venue,
      coverImageUrl: listItem.coverImageUrl,
      fromPricePaisa: listItem.fromPricePaisa,
      organization: listItem.organization,
      description: event.description,
      capacity: event.capacity,
      ticketTypes: ticketRows.map(toPublicTicketTypeDto),
    };
  }

  async listOrgEvents(
    organizationId: string,
    callerUserId: string,
    query: OrgEventsQueryDto,
  ): Promise<{ items: OrganizationEventViewDto[]; meta: PaginationMeta }> {
    await this.organizationsService.requireOrgAdmin(organizationId, callerUserId);
    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const params: unknown[] = query.status
      ? [organizationId, query.status]
      : [organizationId];
    const whereSql = query.status
      ? 'organization_id = $1 AND status = $2'
      : 'organization_id = $1';

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total FROM public.events WHERE ${whereSql}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT ${EVENT_RETURNING_COLUMNS}
         FROM public.events
        WHERE ${whereSql}
        ORDER BY start_time DESC, id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    )) as EventRow[];

    return {
      items: rows.map(toOrgEventView),
      meta: { page, limit, total },
    };
  }

  async createDraftEvent(
    organizationId: string,
    callerUserId: string,
    dto: CreateEventDto,
  ): Promise<OrganizationEventViewDto> {
    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);
    assertValidTimeRange(
      startTime,
      endTime,
      'endTime',
      'endTime must be later than startTime.',
    );

    const org = await this.organizationsService.requireOrgAdmin(
      organizationId,
      callerUserId,
    );
    this.assertOrganizationActive(org.status);

    const rows = (await this.dataSource.query(
      `INSERT INTO public.events (
         organization_id, title, category, description, venue,
         start_time, end_time, capacity, cover_image_url, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING ${EVENT_RETURNING_COLUMNS}`,
      [
        organizationId,
        dto.title.trim(),
        dto.category,
        dto.description.trim(),
        dto.venue.trim(),
        startTime,
        endTime,
        dto.capacity,
        dto.coverImageUrl ?? null,
        EventStatus.DRAFT,
      ],
    )) as EventRow[];

    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create draft event.');
    }

    return toOrgEventView(created);
  }

  async getOrgEventDetails(
    organizationId: string,
    eventId: string,
    callerUserId: string,
  ): Promise<OrganizationEventDetailDto> {
    await this.organizationsService.requireOrgAdmin(organizationId, callerUserId);

    const eventRows = (await this.dataSource.query(
      `SELECT ${EVENT_RETURNING_COLUMNS}
         FROM public.events
        WHERE id = $1 AND organization_id = $2`,
      [eventId, organizationId],
    )) as EventRow[];

    const event = eventRows[0];
    if (!event) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.EVENT_NOT_FOUND,
        'Event not found.',
      );
    }

    const ticketRows = (await this.dataSource.query(
      `SELECT id, event_id, name, price_paisa, quantity, sold, sales_start_at, sales_end_at
         FROM public.ticket_types
        WHERE event_id = $1
        ORDER BY created_at ASC, id ASC`,
      [eventId],
    )) as TicketTypeRow[];

    const view = toOrgEventView(event);
    return {
      id: view.id,
      organizationId: view.organizationId,
      title: view.title,
      category: view.category,
      description: view.description,
      venue: view.venue,
      startTime: view.startTime,
      endTime: view.endTime,
      capacity: view.capacity,
      coverImageUrl: view.coverImageUrl,
      status: view.status,
      publishedAt: view.publishedAt,
      cancelledAt: view.cancelledAt,
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
      ticketTypes: ticketRows.map(toOrgTicketTypeDto),
    };
  }

  async updateEvent(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    dto: UpdateEventDto,
  ): Promise<OrganizationEventViewDto> {
    if (!hasAnyDefinedField(dto)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'At least one field must be provided to update an event.',
      );
    }

    const { updatedView, notifyTitle } = await this.dataSource.transaction(
      async (manager) => {
      const org = await this.organizationsService.requireOrgAdmin(
        organizationId,
        callerUserId,
        manager,
      );
      const locked = await this.lockOrgEventForUpdate(
        manager,
        organizationId,
        eventId,
      );
      this.assertOrganizationActive(org.status);

      if (locked.status === EventStatus.CANCELLED) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          'A cancelled event cannot be edited.',
        );
      }

      if (locked.status === EventStatus.PUBLISHED) {
        const disallowed = PUBLISHED_DISALLOWED_FIELDS.filter(
          (field) => dto[field] !== undefined,
        );
        if (disallowed.length > 0) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.FIELD_NOT_EDITABLE,
            'Only startTime, endTime, venue, and capacity can be edited on a published event.',
            { fields: disallowed },
          );
        }
      }

      const nextTitle =
        dto.title !== undefined ? dto.title.trim() : locked.title;
      const nextCategory = dto.category ?? locked.category;
      const nextDescription =
        dto.description !== undefined
          ? dto.description.trim()
          : locked.description;
      const nextVenue =
        dto.venue !== undefined ? dto.venue.trim() : locked.venue;
      const nextStart =
        dto.startTime !== undefined
          ? new Date(dto.startTime)
          : locked.start_time;
      const nextEnd =
        dto.endTime !== undefined ? new Date(dto.endTime) : locked.end_time;
      const nextCapacity = dto.capacity ?? locked.capacity;
      const nextCoverUrl =
        dto.coverImageUrl !== undefined
          ? dto.coverImageUrl
          : locked.cover_image_url;

      assertValidTimeRange(
        nextStart,
        nextEnd,
        'endTime',
        'endTime must be later than startTime.',
      );

      if (nextCapacity < locked.capacity) {
        const totalTicketQuantity = await this.sumTicketQuantities(
          manager,
          eventId,
        );
        if (nextCapacity < totalTicketQuantity) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CAPACITY_EXCEEDED,
            'Event capacity cannot be lower than the sum of ticket type quantities.',
          );
        }
      }

      const [rows] = (await manager.query(
        `UPDATE public.events
            SET title = $1,
                category = $2,
                description = $3,
                venue = $4,
                start_time = $5,
                end_time = $6,
                capacity = $7,
                cover_image_url = $8
          WHERE id = $9 AND organization_id = $10
          RETURNING ${EVENT_RETURNING_COLUMNS}`,
        [
          nextTitle,
          nextCategory,
          nextDescription,
          nextVenue,
          nextStart,
          nextEnd,
          nextCapacity,
          nextCoverUrl,
          eventId,
          organizationId,
        ],
      )) as [EventRow[], number];

      const updated = rows[0];
      if (!updated) {
        throw new Error('Failed to update event.');
      }

      const scheduleOrVenueChanged =
        locked.status === EventStatus.PUBLISHED &&
        (nextStart.getTime() !== locked.start_time.getTime() ||
          nextEnd.getTime() !== locked.end_time.getTime() ||
          nextVenue !== locked.venue);

      return {
        updatedView: toOrgEventView(updated),
        notifyTitle: scheduleOrVenueChanged ? updated.title : null,
      };
    });

    if (notifyTitle) {
      await this.notificationsService.notifyOrgAdmins(
        organizationId,
        {
          type: NotificationType.EVENT_UPDATED,
          title: `Event updated: ${notifyTitle}`,
          body: `Schedule or venue details for "${notifyTitle}" were updated.`,
          refType: NotificationRefType.EVENT,
          refId: updatedView.id,
        },
        callerUserId,
      );

      const ticketTableCheck = (await this.dataSource.query(
        `SELECT to_regclass('public.tickets') IS NOT NULL AS exists`,
      )) as Array<{ exists: boolean }> | undefined;
      if (Array.isArray(ticketTableCheck) && ticketTableCheck[0]?.exists) {
        const purchaserRows = (await this.dataSource.query(
          `SELECT DISTINCT purchaser_id
             FROM public.tickets
            WHERE event_id = $1 AND status IN ('ISSUED', 'CHECKED_IN')`,
          [updatedView.id],
        )) as Array<{ purchaser_id: string }> | undefined;
        const purchaserIds = Array.isArray(purchaserRows)
          ? purchaserRows.map((row) => row.purchaser_id)
          : [];
        if (purchaserIds.length > 0) {
          await this.notificationsService.notifyUsers(purchaserIds, {
            type: NotificationType.EVENT_UPDATED,
            title: `Event updated: ${notifyTitle}`,
            body: `Schedule or venue details for "${notifyTitle}" were updated.`,
            refType: NotificationRefType.EVENT,
            refId: updatedView.id,
          });
        }
      }
    }

    return updatedView;
  }

  async deleteDraftEvent(
    organizationId: string,
    eventId: string,
    callerUserId: string,
  ): Promise<EventSuccessDto> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const org = await this.organizationsService.requireOrgAdmin(
          organizationId,
          callerUserId,
          manager,
        );
        const locked = await this.lockOrgEventForUpdate(
          manager,
          organizationId,
          eventId,
        );
        this.assertOrganizationActive(org.status);

        if (locked.status !== EventStatus.DRAFT) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.INVALID_TRANSITION,
            'Only draft events can be deleted.',
          );
        }

        const countRows = (await manager.query(
          `SELECT count(*)::int AS cnt FROM public.ticket_types WHERE event_id = $1`,
          [eventId],
        )) as Array<{ cnt: number }>;

        if ((countRows[0]?.cnt ?? 0) > 0) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.EVENT_HAS_TICKET_TYPES,
            'Delete all ticket types before deleting this draft event.',
          );
        }

        await manager.query(
          `DELETE FROM public.events WHERE id = $1 AND organization_id = $2`,
          [eventId, organizationId],
        );

        return { success: true };
      });
    } catch (error) {
      if (error instanceof AppException) {
        throw error;
      }
      const { code } = getDriverErrorCodeAndConstraint(error);
      if (code === '23503') {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.EVENT_HAS_TICKET_TYPES,
          'Delete all ticket types before deleting this draft event.',
        );
      }
      throw error;
    }
  }

  async publishEvent(
    organizationId: string,
    eventId: string,
    callerUserId: string,
  ): Promise<OrganizationEventViewDto> {
    return this.dataSource.transaction(async (manager) => {
      const org = await this.organizationsService.requireOrgAdmin(
        organizationId,
        callerUserId,
        manager,
      );
      const locked = await this.lockOrgEventForUpdate(
        manager,
        organizationId,
        eventId,
      );
      this.assertOrganizationActive(org.status);

      if (locked.status !== EventStatus.DRAFT) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          'Only draft events can be published.',
        );
      }

      const statsRows = (await manager.query(
        `SELECT count(*)::int AS cnt, COALESCE(SUM(quantity), 0)::int AS total_qty
           FROM public.ticket_types
          WHERE event_id = $1`,
        [eventId],
      )) as Array<{ cnt: number; total_qty: number }>;

      const stats = statsRows[0] ?? { cnt: 0, total_qty: 0 };
      const reasons: PublishFailureReason[] = [];

      if (stats.cnt === 0) {
        reasons.push(PublishFailureReason.NO_TICKET_TYPES);
      }
      const nowMs = locked.db_now ? locked.db_now.getTime() : Date.now();
      if (locked.start_time.getTime() <= nowMs) {
        reasons.push(PublishFailureReason.START_IN_PAST);
      }
      if (stats.total_qty > locked.capacity) {
        reasons.push(PublishFailureReason.CAPACITY_EXCEEDED);
      }

      if (reasons.length > 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.PUBLISH_PRECONDITION_FAILED,
          'Event does not meet all publishing requirements.',
          { reasons },
        );
      }

      const [rows] = (await manager.query(
        `UPDATE public.events
            SET status = $1,
                published_at = now()
          WHERE id = $2 AND organization_id = $3
          RETURNING ${EVENT_RETURNING_COLUMNS}`,
        [EventStatus.PUBLISHED, eventId, organizationId],
      )) as [EventRow[], number];

      const published = rows[0];
      if (!published) {
        throw new Error('Failed to publish event.');
      }

      return toOrgEventView(published);
    });
  }

  /**
   * Transitions a PUBLISHED event to CANCELLED under an exclusive row lock.
   * Accepts an optional EntityManager so TicketsService (Phase 6) can void
   * issued tickets in the same transaction; when called directly, sends
   * post-commit admin notifications. Suspended organizations may cancel.
   */
  async cancelEvent(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    manager?: EntityManager,
  ): Promise<OrganizationEventViewDto> {
    const runCancel = async (
      txManager: EntityManager,
    ): Promise<OrganizationEventViewDto> => {
      await this.organizationsService.requireOrgAdmin(
        organizationId,
        callerUserId,
        txManager,
      );
      const locked = await this.lockOrgEventForUpdate(
        txManager,
        organizationId,
        eventId,
      );

      if (locked.status !== EventStatus.PUBLISHED) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          'Only published events can be cancelled.',
        );
      }

      const [rows] = (await txManager.query(
        `UPDATE public.events
            SET status = $1,
                cancelled_at = now()
          WHERE id = $2 AND organization_id = $3
          RETURNING ${EVENT_RETURNING_COLUMNS}`,
        [EventStatus.CANCELLED, eventId, organizationId],
      )) as [EventRow[], number];

      const cancelled = rows[0];
      if (!cancelled) {
        throw new Error('Failed to cancel event.');
      }

      return toOrgEventView(cancelled);
    };

    if (manager) {
      return runCancel(manager);
    }

    const cancelledView = await this.dataSource.transaction(runCancel);

    await this.notificationsService.notifyOrgAdmins(
      organizationId,
      {
        type: NotificationType.EVENT_CANCELLED,
        title: `Event cancelled: ${cancelledView.title}`,
        body: `"${cancelledView.title}" has been cancelled.`,
        refType: NotificationRefType.EVENT,
        refId: cancelledView.id,
      },
      callerUserId,
    );

    return cancelledView;
  }

  async createTicketType(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    dto: CreateTicketTypeDto,
  ): Promise<OrganizationTicketTypeDto> {
    const salesStartAt = dto.salesStartAt ? new Date(dto.salesStartAt) : null;
    const salesEndAt = dto.salesEndAt ? new Date(dto.salesEndAt) : null;
    assertValidSalesWindow(salesStartAt, salesEndAt);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const org = await this.organizationsService.requireOrgAdmin(
          organizationId,
          callerUserId,
          manager,
        );
        const locked = await this.lockOrgEventForUpdate(
          manager,
          organizationId,
          eventId,
        );
        this.assertOrganizationActive(org.status);

        if (locked.status === EventStatus.CANCELLED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.INVALID_TRANSITION,
            'Cannot add ticket types to a cancelled event.',
          );
        }

        const existingSum = await this.sumTicketQuantities(manager, eventId);
        if (existingSum + dto.quantity > locked.capacity) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CAPACITY_EXCEEDED,
            'Total ticket type quantity exceeds event capacity.',
          );
        }

        const rows = (await manager.query(
          `INSERT INTO public.ticket_types (
             event_id, name, price_paisa, quantity, sales_start_at, sales_end_at
           )
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, event_id, name, price_paisa, quantity, sold, sales_start_at, sales_end_at`,
          [
            eventId,
            dto.name.trim(),
            dto.pricePaisa,
            dto.quantity,
            salesStartAt,
            salesEndAt,
          ],
        )) as TicketTypeRow[];

        const created = rows[0];
        if (!created) {
          throw new Error('Failed to create ticket type.');
        }

        return toOrgTicketTypeDto(created);
      });
    } catch (error) {
      const { code, constraint } = getDriverErrorCodeAndConstraint(error);
      if (code === '23505' && constraint === 'uq_ticket_types_event_name') {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.DUPLICATE_TICKET_TYPE,
          'A ticket type with this name already exists for this event.',
        );
      }
      throw error;
    }
  }

  async updateTicketType(
    organizationId: string,
    eventId: string,
    ticketTypeId: string,
    callerUserId: string,
    dto: UpdateTicketTypeDto,
  ): Promise<OrganizationTicketTypeDto> {
    if (!hasAnyDefinedField(dto)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'At least one field must be provided to update a ticket type.',
      );
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const org = await this.organizationsService.requireOrgAdmin(
          organizationId,
          callerUserId,
          manager,
        );
        const lockedEvent = await this.lockOrgEventForUpdate(
          manager,
          organizationId,
          eventId,
        );
        this.assertOrganizationActive(org.status);

        if (lockedEvent.status === EventStatus.CANCELLED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.INVALID_TRANSITION,
            'Cannot edit ticket types of a cancelled event.',
          );
        }

        const existingRows = (await manager.query(
          `SELECT id, event_id, name, price_paisa, quantity, sold, sales_start_at, sales_end_at
             FROM public.ticket_types
            WHERE id = $1 AND event_id = $2
            FOR UPDATE`,
          [ticketTypeId, eventId],
        )) as TicketTypeRow[];

        const existing = existingRows[0];
        if (!existing) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.TICKET_TYPE_NOT_FOUND,
            'Ticket type not found.',
          );
        }

        const nextName =
          dto.name !== undefined ? dto.name.trim() : existing.name;
        const nextPricePaisa = dto.pricePaisa ?? existing.price_paisa;
        const nextQuantity = dto.quantity ?? existing.quantity;
        const nextSalesStart =
          dto.salesStartAt !== undefined
            ? dto.salesStartAt
              ? new Date(dto.salesStartAt)
              : null
            : existing.sales_start_at;
        const nextSalesEnd =
          dto.salesEndAt !== undefined
            ? dto.salesEndAt
              ? new Date(dto.salesEndAt)
              : null
            : existing.sales_end_at;

        assertValidSalesWindow(nextSalesStart, nextSalesEnd);

        if (nextQuantity < existing.sold) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.QUANTITY_BELOW_SOLD,
            'Ticket type quantity cannot be less than sold tickets.',
          );
        }

        const otherSum = await this.sumTicketQuantities(
          manager,
          eventId,
          ticketTypeId,
        );
        if (otherSum + nextQuantity > lockedEvent.capacity) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CAPACITY_EXCEEDED,
            'Total ticket type quantity exceeds event capacity.',
          );
        }

        const [updatedRows] = (await manager.query(
          `UPDATE public.ticket_types
              SET name = $1,
                  price_paisa = $2,
                  quantity = $3,
                  sales_start_at = $4,
                  sales_end_at = $5
            WHERE id = $6 AND event_id = $7 AND sold <= $3
            RETURNING id, event_id, name, price_paisa, quantity, sold, sales_start_at, sales_end_at`,
          [
            nextName,
            nextPricePaisa,
            nextQuantity,
            nextSalesStart,
            nextSalesEnd,
            ticketTypeId,
            eventId,
          ],
        )) as [TicketTypeRow[], number];

        const updated = updatedRows[0];
        if (!updated) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.QUANTITY_BELOW_SOLD,
            'Ticket type quantity cannot be less than sold tickets.',
          );
        }

        return toOrgTicketTypeDto(updated);
      });
    } catch (error) {
      const { code, constraint } = getDriverErrorCodeAndConstraint(error);
      if (code === '23505' && constraint === 'uq_ticket_types_event_name') {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.DUPLICATE_TICKET_TYPE,
            'A ticket type with this name already exists for this event.',
          );
      }
      throw error;
    }
  }

  async deleteTicketType(
    organizationId: string,
    eventId: string,
    ticketTypeId: string,
    callerUserId: string,
  ): Promise<EventSuccessDto> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const org = await this.organizationsService.requireOrgAdmin(
          organizationId,
          callerUserId,
          manager,
        );
        const lockedEvent = await this.lockOrgEventForUpdate(
          manager,
          organizationId,
          eventId,
        );
        this.assertOrganizationActive(org.status);

        const existingRows = (await manager.query(
          `SELECT id, event_id, name, price_paisa, quantity, sold, sales_start_at, sales_end_at
             FROM public.ticket_types
            WHERE id = $1 AND event_id = $2
            FOR UPDATE`,
          [ticketTypeId, eventId],
        )) as TicketTypeRow[];

        const existing = existingRows[0];
        if (!existing) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.TICKET_TYPE_NOT_FOUND,
            'Ticket type not found.',
          );
        }

        if (lockedEvent.status === EventStatus.CANCELLED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.INVALID_TRANSITION,
            'Cannot delete ticket types of a cancelled event.',
          );
        }

        if (existing.sold > 0) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.TICKET_TYPE_IN_USE,
            'Cannot delete a ticket type that already has sold tickets.',
          );
        }

        if (lockedEvent.status === EventStatus.PUBLISHED) {
          const countRows = (await manager.query(
            `SELECT count(*)::int AS cnt FROM public.ticket_types WHERE event_id = $1`,
            [eventId],
          )) as Array<{ cnt: number }>;
          if ((countRows[0]?.cnt ?? 0) <= 1) {
            throw new AppException(
              HttpStatus.CONFLICT,
              ErrorCode.LAST_TICKET_TYPE,
              'Cannot delete the last remaining ticket type of a published event.',
            );
          }
        }

        await manager.query(
          `DELETE FROM public.ticket_types WHERE id = $1 AND event_id = $2`,
          [ticketTypeId, eventId],
        );

        return { success: true };
      });
    } catch (error) {
      const { code } = getDriverErrorCodeAndConstraint(error);
      if (code === '23503') {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.TICKET_TYPE_IN_USE,
          'Ticket type is referenced by existing orders and cannot be deleted.',
        );
      }
      throw error;
    }
  }

  /**
   * Acquires a shared row lock (`FOR SHARE`) on the event row inside the
   * caller's transaction and returns locked event/org/ticket-type eligibility.
   */
  async lockAndReadCheckoutContext(
    eventId: string,
    ticketTypeId: string,
    manager: EntityManager,
  ): Promise<CheckoutContext | null> {
    const rows = (await manager.query(
      `SELECT e.id AS event_id,
              e.title AS event_title,
              e.start_time AS event_start_time,
              e.end_time AS event_end_time,
              e.venue AS event_venue,
              e.status AS event_status,
              org.status AS org_status,
              tt.id AS ticket_type_id,
              tt.name AS ticket_type_name,
              tt.price_paisa,
              (tt.quantity - tt.sold)::int AS available,
              tt.sales_start_at,
              tt.sales_end_at,
              now() AS db_now
         FROM public.events e
         JOIN public.organizations org ON org.id = e.organization_id
         LEFT JOIN public.ticket_types tt ON tt.id = $2 AND tt.event_id = e.id
        WHERE e.id = $1
          FOR SHARE OF e`,
      [eventId, ticketTypeId],
    )) as Array<{
      event_id: string;
      event_title: string;
      event_start_time: Date;
      event_end_time: Date;
      event_venue: string;
      event_status: EventStatus;
      org_status: OrganizationStatus;
      ticket_type_id: string | null;
      ticket_type_name: string | null;
      price_paisa: number | null;
      available: number | null;
      sales_start_at: Date | null;
      sales_end_at: Date | null;
      db_now: Date;
    }>;

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      eventId: row.event_id,
      eventTitle: row.event_title,
      eventStartTime: row.event_start_time,
      eventEndTime: row.event_end_time,
      eventVenue: row.event_venue,
      eventStatus: row.event_status,
      orgStatus: row.org_status,
      ticketTypeId: row.ticket_type_id,
      ticketTypeName: row.ticket_type_name,
      pricePaisa: row.price_paisa,
      available: row.available,
      salesStartAt: row.sales_start_at,
      salesEndAt: row.sales_end_at,
      dbNow: row.db_now,
    };
  }

  /**
   * Acquires a shared row lock (`FOR SHARE`) on an event row inside a payment
   * transaction and returns its current status (02 §8.3, §8.9).
   */
  async lockEventStatusForShare(
    eventId: string,
    manager: EntityManager,
  ): Promise<EventStatus | null> {
    const rows = (await manager.query(
      `SELECT status FROM public.events WHERE id = $1 FOR SHARE`,
      [eventId],
    )) as Array<{ status: EventStatus }>;
    return rows[0]?.status ?? null;
  }

  /**
   * Atomically allocates ticket inventory inside a confirmation or
   * issue-tickets transaction (02 §8.2). Returns false when sold + qty > quantity.
   */
  async allocateTicketInventory(
    ticketTypeId: string,
    quantity: number,
    manager: EntityManager,
  ): Promise<boolean> {
    const [rows] = (await manager.query(
      `UPDATE public.ticket_types
          SET sold = sold + $1
        WHERE id = $2 AND sold + $1 <= quantity
      RETURNING id`,
      [quantity, ticketTypeId],
    )) as [Array<{ id: string }>, number];
    return rows.length === 1;
  }

  /**
   * Verifies that the caller is an ORG_ADMIN of the given organization without
   * forcing downstream modules (such as payments) to import OrganizationsModule.
   */
  async verifyOrgAdminMembership(
    organizationId: string,
    callerUserId: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.organizationsService.requireOrgAdmin(
      organizationId,
      callerUserId,
      manager,
    );
  }

  async assertEventBelongsToOrg(
    organizationId: string,
    eventId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `SELECT 1 FROM public.events WHERE id = $1 AND organization_id = $2`,
      [eventId, organizationId],
    )) as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.EVENT_NOT_FOUND,
        'Event not found.',
      );
    }
  }

  private assertOrganizationActive(status: OrganizationStatus): void {
    if (status !== OrganizationStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.ORGANIZATION_SUSPENDED,
        'This action is not allowed while the organization is suspended.',
      );
    }
  }

  private async lockOrgEventForUpdate(
    manager: EntityManager,
    organizationId: string,
    eventId: string,
  ): Promise<EventRow> {
    const rows = (await manager.query(
      `SELECT ${EVENT_RETURNING_COLUMNS}, now() AS db_now
         FROM public.events
        WHERE id = $1 AND organization_id = $2
        FOR UPDATE`,
      [eventId, organizationId],
    )) as EventRow[];

    const event = rows[0];
    if (!event) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.EVENT_NOT_FOUND,
        'Event not found.',
      );
    }

    return event;
  }

  private async sumTicketQuantities(
    manager: EntityManager,
    eventId: string,
    excludeTicketTypeId?: string,
  ): Promise<number> {
    const rows = (await manager.query(
      excludeTicketTypeId
        ? `SELECT COALESCE(SUM(quantity), 0)::int AS total
             FROM public.ticket_types
            WHERE event_id = $1 AND id <> $2`
        : `SELECT COALESCE(SUM(quantity), 0)::int AS total
             FROM public.ticket_types
            WHERE event_id = $1`,
      excludeTicketTypeId ? [eventId, excludeTicketTypeId] : [eventId],
    )) as Array<{ total: number }>;

    return rows[0]?.total ?? 0;
  }
}
