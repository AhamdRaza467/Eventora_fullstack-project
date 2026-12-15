import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import { EventStatus } from '../events/events.enums.js';
import {
  type CheckoutContext,
  EventsService,
} from '../events/events.service.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto.js';
import {
  CheckoutOrderDto,
  OrderAttendeeViewDto,
  OrderDetailDto,
  OrderListItemDto,
} from './dto/order-views.dto.js';
import { OrderStatus, PaymentStatus } from './orders.enums.js';

interface OrderSummaryRow {
  id: string;
  status: OrderStatus;
  currency: string;
  total_amount_paisa: number;
  expires_at: Date;
  paid_at: Date | null;
  created_at: Date;
  event_id: string;
  event_title: string;
  event_start_time: Date;
  event_end_time: Date;
  event_venue: string;
  event_status: EventStatus;
  ticket_type_id: string;
  ticket_type_name: string;
  quantity: number;
  unit_price_paisa: number;
  order_item_id: string;
  payment_status?: PaymentStatus | null;
}

interface AttendeeRow {
  seq_no: number;
  attendee_name: string;
}

function toCustomerBaseFields(row: OrderSummaryRow) {
  return {
    id: row.id,
    status: row.status,
    currency: 'PKR' as const,
    event: {
      id: row.event_id,
      title: row.event_title,
      startTime: row.event_start_time.toISOString(),
      endTime: row.event_end_time.toISOString(),
      venue: row.event_venue,
      status: row.event_status,
    },
    ticketType: {
      id: row.ticket_type_id,
      name: row.ticket_type_name,
    },
    quantity: Number(row.quantity),
    unitPricePaisa: row.unit_price_paisa,
    totalAmountPaisa: row.total_amount_paisa,
    expiresAt: row.expires_at.toISOString(),
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly eventsService: EventsService,
  ) {}

  async createCheckoutOrder(
    userId: string,
    dto: CreateOrderDto,
  ): Promise<{ order: CheckoutOrderDto; reused: boolean }> {
    if (dto.attendees.length !== dto.quantity) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed.',
        {
          fields: {
            attendees: [
              `attendees must contain exactly ${dto.quantity} entries matching quantity.`,
            ],
          },
        },
      );
    }

    const sanitizedAttendees = dto.attendees.map((a) => a.name.trim());

    return this.dataSource.transaction(async (manager) => {
      // Serialize concurrent checkouts per (user, event) per architecture §8.9 & F4.2.
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtextextended('checkout:' || $1 || ':' || $2, 0))`,
        [userId, dto.eventId],
      );

      // Acquire event FOR SHARE first per lock order (1) event -> (2) payment -> (3) order.
      const context = await this.eventsService.lockAndReadCheckoutContext(
        dto.eventId,
        dto.ticketTypeId,
        manager,
      );

      this.assertCheckoutEligibility(context, dto.quantity);

      const blockedOrderId = await this.findUnresolvedPaymentOrderId(
        manager,
        userId,
        dto.eventId,
      );
      if (blockedOrderId) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.PAYMENT_STILL_PENDING,
          'An unresolved payment already exists for this event.',
          { orderId: blockedOrderId },
        );
      }

      const existingRow = await this.findReusablePendingOrder(
        manager,
        userId,
        dto.eventId,
        dto.ticketTypeId,
      );
      if (existingRow) {
        const existingAttendees = await this.loadAttendees(
          manager,
          existingRow.order_item_id,
        );
        return {
          reused: true,
          order: {
            ...toCustomerBaseFields(existingRow),
            attendees: existingAttendees,
            reused: true,
          },
        };
      }

      const unitPricePaisa = context.pricePaisa!;
      const totalAmountPaisa = unitPricePaisa * dto.quantity;

      const orderRows = (await manager.query(
        `INSERT INTO public.orders (
           user_id, event_id, status, currency, total_amount_paisa, expires_at
         )
         VALUES ($1, $2, $3, 'PKR', $4, now() + interval '15 minutes')
         RETURNING id, status, currency, total_amount_paisa, expires_at, paid_at, created_at`,
        [userId, dto.eventId, OrderStatus.PENDING_PAYMENT, totalAmountPaisa],
      )) as Array<{
        id: string;
        status: OrderStatus;
        currency: string;
        total_amount_paisa: number;
        expires_at: Date;
        paid_at: Date | null;
        created_at: Date;
      }>;

      const insertedOrder = orderRows[0];
      if (!insertedOrder) {
        throw new Error('Failed to insert order.');
      }

      const itemRows = (await manager.query(
        `INSERT INTO public.order_items (
           order_id, event_id, ticket_type_id, quantity, unit_price_paisa, line_total_paisa
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          insertedOrder.id,
          dto.eventId,
          dto.ticketTypeId,
          dto.quantity,
          unitPricePaisa,
          totalAmountPaisa,
        ],
      )) as Array<{ id: string }>;

      const insertedItem = itemRows[0];
      if (!insertedItem) {
        throw new Error('Failed to insert order item.');
      }

      const seqNos = sanitizedAttendees.map((_, index) => index + 1);
      await manager.query(
        `INSERT INTO public.order_attendees (order_item_id, seq_no, attendee_name)
         SELECT $1, u.seq_no, u.attendee_name
           FROM unnest($2::smallint[], $3::varchar[]) AS u(seq_no, attendee_name)`,
        [insertedItem.id, seqNos, sanitizedAttendees],
      );

      const attendees: OrderAttendeeViewDto[] = sanitizedAttendees.map(
        (name, index) => ({
          seqNo: index + 1,
          name,
        }),
      );

      return {
        reused: false,
        order: {
          id: insertedOrder.id,
          status: insertedOrder.status,
          currency: 'PKR',
          event: {
            id: context.eventId,
            title: context.eventTitle,
            startTime: context.eventStartTime.toISOString(),
            endTime: context.eventEndTime.toISOString(),
            venue: context.eventVenue,
            status: context.eventStatus,
          },
          ticketType: {
            id: context.ticketTypeId!,
            name: context.ticketTypeName!,
          },
          quantity: dto.quantity,
          unitPricePaisa,
          totalAmountPaisa,
          expiresAt: insertedOrder.expires_at.toISOString(),
          paidAt: insertedOrder.paid_at
            ? insertedOrder.paid_at.toISOString()
            : null,
          createdAt: insertedOrder.created_at.toISOString(),
          attendees,
          reused: false,
        },
      };
    });
  }

  async listMyOrders(
    userId: string,
    query: ListOrdersQueryDto,
  ): Promise<{ items: OrderListItemDto[]; meta: PaginationMeta }> {
    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const conditions: string[] = ['o.user_id = $1'];
    const params: unknown[] = [userId];

    if (query.status) {
      params.push(query.status);
      conditions.push(`o.status = $${params.length}`);
    }
    if (query.eventId) {
      params.push(query.eventId);
      conditions.push(`o.event_id = $${params.length}`);
    }

    const whereSql = conditions.join(' AND ');

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.orders o
        WHERE ${whereSql}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const paymentsExist = await this.tableExists(this.dataSource, 'public.payments');
    const paymentJoin = paymentsExist
      ? 'LEFT JOIN public.payments p ON p.order_id = o.id'
      : '';
    const paymentSelect = paymentsExist
      ? 'p.status AS payment_status'
      : 'NULL::varchar AS payment_status';

    const listParams = [...params, limit, offset];
    const rows = (await this.dataSource.query(
      `SELECT o.id, o.status, o.currency, o.total_amount_paisa,
              o.expires_at, o.paid_at, o.created_at,
              e.id AS event_id, e.title AS event_title,
              e.start_time AS event_start_time, e.end_time AS event_end_time,
              e.venue AS event_venue, e.status AS event_status,
              tt.id AS ticket_type_id, tt.name AS ticket_type_name,
              oi.id AS order_item_id, oi.quantity, oi.unit_price_paisa,
              ${paymentSelect}
         FROM public.orders o
         JOIN public.order_items oi ON oi.order_id = o.id
         JOIN public.events e ON e.id = o.event_id
         JOIN public.ticket_types tt ON tt.id = oi.ticket_type_id
         ${paymentJoin}
        WHERE ${whereSql}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams,
    )) as OrderSummaryRow[];

    return {
      items: rows.map((row) => ({
        ...toCustomerBaseFields(row),
        paymentStatus: row.payment_status ?? null,
      })),
      meta: { page, limit, total },
    };
  }

  async getMyOrderDetails(
    userId: string,
    orderId: string,
    executor: DataSource | EntityManager = this.dataSource,
  ): Promise<OrderDetailDto> {
    const rows = (await executor.query(
      `SELECT o.id, o.status, o.currency, o.total_amount_paisa,
              o.expires_at, o.paid_at, o.created_at,
              e.id AS event_id, e.title AS event_title,
              e.start_time AS event_start_time, e.end_time AS event_end_time,
              e.venue AS event_venue, e.status AS event_status,
              tt.id AS ticket_type_id, tt.name AS ticket_type_name,
              oi.id AS order_item_id, oi.quantity, oi.unit_price_paisa
         FROM public.orders o
         JOIN public.order_items oi ON oi.order_id = o.id
         JOIN public.events e ON e.id = o.event_id
         JOIN public.ticket_types tt ON tt.id = oi.ticket_type_id
        WHERE o.id = $1 AND o.user_id = $2`,
      [orderId, userId],
    )) as OrderSummaryRow[];

    const order = rows[0];
    if (!order) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORDER_NOT_FOUND,
        'Order not found.',
      );
    }

    const attendees = await this.loadAttendees(executor, order.order_item_id);

    return {
      ...toCustomerBaseFields(order),
      attendees,
      payment: null,
      tickets: [],
    };
  }

  /**
   * Safely abandons an unpaid PENDING_PAYMENT order by moving it to EXPIRED
   * only when no payment attempt exists in public.payments, preserving full
   * order history and releasing pending-order reuse for the customer.
   */
  async cancelUnpaidPendingOrder(
    userId: string,
    orderId: string,
  ): Promise<OrderDetailDto> {
    return this.dataSource.transaction(async (manager) => {
      const baseRows = (await manager.query(
        `SELECT o.event_id
           FROM public.orders o
          WHERE o.id = $1 AND o.user_id = $2`,
        [orderId, userId],
      )) as Array<{ event_id: string }>;

      const base = baseRows[0];
      if (!base) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.ORDER_NOT_FOUND,
          'Order not found.',
        );
      }

      // Strict lock order: (1) event FOR SHARE -> (2) payment FOR UPDATE -> (3) order FOR UPDATE
      await this.eventsService.lockEventStatusForShare(base.event_id, manager);

      const paymentsExist = await this.tableExists(manager, 'public.payments');
      let existingPayment: { id: string; status: PaymentStatus } | undefined;
      if (paymentsExist) {
        const paymentRows = (await manager.query(
          `SELECT id, status
             FROM public.payments
            WHERE order_id = $1
            FOR UPDATE`,
          [orderId],
        )) as Array<{ id: string; status: PaymentStatus }>;
        existingPayment = paymentRows[0];
      }

      const orderRows = (await manager.query(
        `SELECT id, status
           FROM public.orders
          WHERE id = $1 AND user_id = $2
          FOR UPDATE`,
        [orderId, userId],
      )) as Array<{ id: string; status: OrderStatus }>;

      const order = orderRows[0];
      if (!order) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.ORDER_NOT_FOUND,
          'Order not found.',
        );
      }

      if (order.status !== OrderStatus.PENDING_PAYMENT) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          order.status === OrderStatus.PAID
            ? 'Paid orders cannot be cancelled.'
            : 'Only unpaid pending orders can be cancelled.',
        );
      }

      if (existingPayment) {
        this.throwConflictForPayment(orderId, existingPayment.status);
      }

      const notExistsSql = paymentsExist
        ? 'AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = $2)'
        : '';

      const [updatedRows] = (await manager.query(
        `UPDATE public.orders
            SET status = $1
          WHERE id = $2
            AND status = $3
            ${notExistsSql}
        RETURNING id`,
        [OrderStatus.EXPIRED, order.id, OrderStatus.PENDING_PAYMENT],
      )) as [Array<{ id: string }>, number];

      if (updatedRows.length === 0) {
        if (paymentsExist) {
          const racedRows = (await manager.query(
            `SELECT id, status FROM public.payments WHERE order_id = $1`,
            [orderId],
          )) as Array<{ id: string; status: PaymentStatus }>;
          if (racedRows[0]) {
            this.throwConflictForPayment(orderId, racedRows[0].status);
          }
        }
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          'Only unpaid pending orders can be cancelled.',
        );
      }

      return this.getMyOrderDetails(userId, orderId, manager);
    });
  }

  private throwConflictForPayment(
    orderId: string,
    paymentStatus: PaymentStatus,
  ): never {
    if (paymentStatus === PaymentStatus.SUCCESSFUL) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.INVALID_TRANSITION,
        'Paid orders cannot be cancelled.',
      );
    }
    if (
      paymentStatus === PaymentStatus.INITIATED ||
      paymentStatus === PaymentStatus.PENDING
    ) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.PAYMENT_STILL_PENDING,
        'Cannot cancel this order while a payment attempt is in progress or awaiting verification.',
        { orderId },
      );
    }
    throw new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.INVALID_TRANSITION,
      'Only unpaid pending orders with no started payment can be cancelled.',
    );
  }

  private assertCheckoutEligibility(
    context: CheckoutContext | null,
    quantity: number,
  ): asserts context is CheckoutContext {
    if (!context || context.eventStatus === EventStatus.DRAFT) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.EVENT_NOT_FOUND,
        'Event not found.',
      );
    }

    if (
      context.eventStatus === EventStatus.CANCELLED ||
      context.eventEndTime.getTime() <= context.dbNow.getTime()
    ) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.EVENT_NOT_AVAILABLE,
        'This event is no longer available for ticket purchases.',
      );
    }

    if (context.orgStatus !== OrganizationStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.ORGANIZATION_SUSPENDED,
        'Ticket checkout is blocked while this organization is suspended.',
      );
    }

    if (!context.ticketTypeId || context.pricePaisa === null) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.TICKET_TYPE_NOT_FOUND,
        'Ticket type not found for this event.',
      );
    }

    const nowMs = context.dbNow.getTime();
    if (
      (context.salesStartAt && nowMs < context.salesStartAt.getTime()) ||
      (context.salesEndAt && nowMs >= context.salesEndAt.getTime())
    ) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.SALES_NOT_OPEN,
        'Ticket sales for this tier are not open right now.',
      );
    }

    if ((context.available ?? 0) < quantity) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.OUT_OF_STOCK,
        'Not enough tickets remain for the requested quantity.',
      );
    }
  }

  private async tableExists(
    executor: DataSource | EntityManager,
    qualifiedName: string,
  ): Promise<boolean> {
    const rows = (await executor.query(
      `SELECT to_regclass($1) IS NOT NULL AS exists`,
      [qualifiedName],
    )) as Array<{ exists: boolean }>;
    return Boolean(rows[0]?.exists);
  }

  private async findUnresolvedPaymentOrderId(
    manager: EntityManager,
    userId: string,
    eventId: string,
  ): Promise<string | null> {
    const paymentsExist = await this.tableExists(manager, 'public.payments');
    if (!paymentsExist) {
      return null;
    }

    const rows = (await manager.query(
      `SELECT o.id
         FROM public.orders o
         JOIN public.payments p ON p.order_id = o.id
        WHERE o.user_id = $1
          AND o.event_id = $2
          AND o.status IN ('PENDING_PAYMENT', 'REVIEW_REQUIRED')
          AND (
            p.status = 'PENDING'
            OR (p.status = 'INITIATED' AND o.expires_at < now())
          )
        ORDER BY o.created_at DESC
        LIMIT 1`,
      [userId, eventId],
    )) as Array<{ id: string }>;

    return rows[0]?.id ?? null;
  }

  private async findReusablePendingOrder(
    manager: EntityManager,
    userId: string,
    eventId: string,
    ticketTypeId: string,
  ): Promise<OrderSummaryRow | null> {
    const rows = (await manager.query(
      `SELECT o.id, o.status, o.currency, o.total_amount_paisa,
              o.expires_at, o.paid_at, o.created_at,
              e.id AS event_id, e.title AS event_title,
              e.start_time AS event_start_time, e.end_time AS event_end_time,
              e.venue AS event_venue, e.status AS event_status,
              tt.id AS ticket_type_id, tt.name AS ticket_type_name,
              oi.id AS order_item_id, oi.quantity, oi.unit_price_paisa
         FROM public.orders o
         JOIN public.order_items oi ON oi.order_id = o.id
         JOIN public.events e ON e.id = o.event_id
         JOIN public.ticket_types tt ON tt.id = oi.ticket_type_id
        WHERE o.user_id = $1
          AND o.event_id = $2
          AND o.status = $3
          AND o.expires_at > now()
          AND oi.ticket_type_id = $4
        ORDER BY o.created_at DESC
        LIMIT 1`,
      [userId, eventId, OrderStatus.PENDING_PAYMENT, ticketTypeId],
    )) as OrderSummaryRow[];

    return rows[0] ?? null;
  }

  private async loadAttendees(
    executor: DataSource | EntityManager,
    orderItemId: string,
  ): Promise<OrderAttendeeViewDto[]> {
    const rows = (await executor.query(
      `SELECT seq_no, attendee_name
         FROM public.order_attendees
        WHERE order_item_id = $1
        ORDER BY seq_no ASC`,
      [orderItemId],
    )) as AttendeeRow[];

    return rows.map((row) => ({
      seqNo: Number(row.seq_no),
      name: row.attendee_name,
    }));
  }
}
