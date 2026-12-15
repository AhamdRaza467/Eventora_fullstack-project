import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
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
import { type OrderDetailDto } from '../orders/dto/order-views.dto.js';
import {
  OrderStatus,
  PaymentStatus,
  ReviewReason,
} from '../orders/orders.enums.js';
import { OrdersService } from '../orders/orders.service.js';
import { TicketsService } from '../tickets/tickets.service.js';
import {
  MarkRefundedDto,
  OrgEventOrdersQueryDto,
  OrgNeedsReviewQueryDto,
} from './dto/org-orders.dto.js';
import {
  OrgOrderViewDto,
  PayOrderResponseDto,
} from './dto/payment-views.dto.js';
import {
  NormalizedProviderStatus,
  PAYMENT_PROVIDER_TOKEN,
  PaymentProviderCode,
  type ProviderResultSource,
} from './payments.enums.js';
import type {
  NormalizedProviderResult,
  PaymentProvider,
} from './providers/payment-provider.interface.js';

interface LockedPaymentRow {
  id: string;
  order_id: string;
  provider: PaymentProviderCode;
  merchant_ref: string;
  provider_ref: string | null;
  amount_paisa: number;
  currency: string;
  status: PaymentStatus;
  provider_paid_at: Date | null;
  verified_at: Date | null;
}

interface LockedOrderRow {
  id: string;
  user_id: string;
  event_id: string;
  status: OrderStatus;
  review_reason: ReviewReason | null;
  currency: string;
  total_amount_paisa: number;
  expires_at: Date;
  ticket_type_id: string;
  quantity: number;
  event_title: string;
  organization_id: string;
  db_now: Date;
}

interface CustomerPaymentRow {
  id: string;
  provider: PaymentProviderCode;
  status: PaymentStatus;
  amount_paisa: number;
  currency: string;
  merchant_ref: string;
  provider_ref: string | null;
}

interface OrgOrderRow {
  id: string;
  status: OrderStatus;
  review_reason: ReviewReason | null;
  review_required_at: Date | null;
  created_at: Date;
  expires_at: Date;
  paid_at: Date | null;
  purchaser_id: string;
  purchaser_name: string;
  event_id: string;
  event_title: string;
  ticket_type_id: string;
  ticket_type_name: string;
  quantity: number;
  total_amount_paisa: number;
  currency: string;
  payment_status: PaymentStatus | null;
  payment_amount_paisa: number | null;
  merchant_ref: string | null;
  provider_ref: string | null;
  provider_message: string | null;
  refund_started_at: Date | null;
  refund_reference: string | null;
  refund_note: string | null;
  refund_resolved_at: Date | null;
  refund_resolved_by_id: string | null;
  refund_resolved_by_name: string | null;
}

interface PostCommitNotificationTask {
  purchaserId: string;
  organizationId: string;
  orderId: string;
  eventTitle: string;
  kind:
    | 'TICKET_PURCHASED'
    | 'REVIEW_TICKETS_ISSUED'
    | 'PAYMENT_FAILED'
    | 'ORDER_REVIEW_REQUIRED'
    | 'REVIEW_REFUND_STARTED'
    | 'REVIEW_REFUNDED';
  reviewReason?: ReviewReason | null;
}

function sanitizeRawPayload(
  raw: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    const lower = key.toLowerCase();
    if (
      lower.includes('secret') ||
      lower.includes('salt') ||
      lower.includes('password') ||
      lower.includes('securehash') ||
      lower === 'sig' ||
      lower === 'signature'
    ) {
      continue;
    }
    clean[key] = val;
  }
  return clean;
}

function isUniqueOrderPaymentError(error: unknown): boolean {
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
  return code === '23505' && constraint === 'uq_payments_order';
}

function generateMerchantRef(): string {
  return `T${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function toOrgOrderView(row: OrgOrderRow): OrgOrderViewDto {
  return {
    id: row.id,
    status: row.status,
    reviewReason: row.review_reason,
    reviewRequiredAt: row.review_required_at
      ? row.review_required_at.toISOString()
      : null,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    purchaser: {
      id: row.purchaser_id,
      name: row.purchaser_name,
    },
    event: {
      id: row.event_id,
      title: row.event_title,
    },
    ticketType: {
      id: row.ticket_type_id,
      name: row.ticket_type_name,
    },
    quantity: Number(row.quantity),
    totalAmountPaisa: row.total_amount_paisa,
    currency: 'PKR',
    payment: row.payment_status
      ? {
          status: row.payment_status,
          amountPaisa: row.payment_amount_paisa ?? row.total_amount_paisa,
          merchantReference: row.merchant_ref ?? '',
          providerReference: row.provider_ref,
          providerMessage: row.provider_message,
        }
      : null,
    refund: row.refund_started_at
      ? {
          startedAt: row.refund_started_at.toISOString(),
          refundReference: row.refund_reference,
          note: row.refund_note,
          resolvedAt: row.refund_resolved_at
            ? row.refund_resolved_at.toISOString()
            : null,
          resolvedBy:
            row.refund_resolved_by_id && row.refund_resolved_by_name
              ? {
                  id: row.refund_resolved_by_id,
                  name: row.refund_resolved_by_name,
                }
              : null,
        }
      : null,
  };
}

const ORG_ORDER_SELECT_COLUMNS = `
  SELECT o.id,
         o.status,
         o.review_reason,
         o.review_required_at,
         o.created_at,
         o.expires_at,
         o.paid_at,
         u.id AS purchaser_id,
         u.name AS purchaser_name,
         e.id AS event_id,
         e.title AS event_title,
         tt.id AS ticket_type_id,
         tt.name AS ticket_type_name,
         oi.quantity,
         o.total_amount_paisa,
         o.currency,
         p.status AS payment_status,
         p.amount_paisa AS payment_amount_paisa,
         p.merchant_ref,
         p.provider_ref,
         p.provider_message,
         r.created_at AS refund_started_at,
         r.refund_reference,
         r.note AS refund_note,
         r.resolved_at AS refund_resolved_at,
         ru.id AS refund_resolved_by_id,
         ru.name AS refund_resolved_by_name
    FROM public.orders o
    JOIN public.users u ON u.id = o.user_id
    JOIN public.order_items oi ON oi.order_id = o.id
    JOIN public.events e ON e.id = o.event_id
    JOIN public.ticket_types tt ON tt.id = oi.ticket_type_id
    LEFT JOIN public.payments p ON p.order_id = o.id
    LEFT JOIN public.order_refunds r ON r.order_id = o.id
    LEFT JOIN public.users ru ON ru.id = r.resolved_by
`;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly ordersService: OrdersService,
    private readonly eventsService: EventsService,
    private readonly ticketsService: TicketsService,
    private readonly notificationsService: NotificationsService,
    @Inject(PAYMENT_PROVIDER_TOKEN)
    private readonly paymentProvider: PaymentProvider,
  ) {}

  async getCustomerOrderDetailsWithStatusCheck(
    userId: string,
    orderId: string,
  ): Promise<OrderDetailDto> {
    await this.ordersService.getMyOrderDetails(userId, orderId);

    const claimedRows = (await this.dataSource.query(
      `UPDATE public.payments p
          SET last_checked_at = now()
         FROM public.orders o
        WHERE p.order_id = o.id
          AND o.id = $1
          AND o.user_id = $2
          AND p.status IN ('INITIATED', 'PENDING')
          AND (p.last_checked_at IS NULL OR p.last_checked_at < now() - interval '15 seconds')
      RETURNING p.id, p.order_id, p.merchant_ref, p.provider_ref, p.amount_paisa, p.currency`,
      [orderId, userId],
    )) as [
      Array<{
        id: string;
        order_id: string;
        merchant_ref: string;
        provider_ref: string | null;
        amount_paisa: number;
        currency: string;
      }>,
      number,
    ];

    const claimed = claimedRows[0][0];
    if (claimed) {
      try {
        const providerResult = await this.paymentProvider.getStatus({
          paymentId: claimed.id,
          orderId: claimed.order_id,
          merchantRef: claimed.merchant_ref,
          providerRef: claimed.provider_ref,
          amountPaisa: claimed.amount_paisa,
          currency: 'PKR',
        });
        if (providerResult.status !== NormalizedProviderStatus.UNKNOWN) {
          await this.applyProviderResult(
            claimed.id,
            providerResult,
            'POLL_STATUS_CHECK',
          );
        }
      } catch {
        // Polling status checks are best-effort; stored state is returned safely.
      }
    }

    const baseDetail = await this.ordersService.getMyOrderDetails(userId, orderId);
    const paymentRows = (await this.dataSource.query(
      `SELECT id, provider, status, amount_paisa, currency, merchant_ref, provider_ref
         FROM public.payments
        WHERE order_id = $1`,
      [orderId],
    )) as CustomerPaymentRow[];

    const payment = paymentRows[0];
    const tickets = await this.ticketsService.listTicketsForOrder(orderId);

    return {
      id: baseDetail.id,
      status: baseDetail.status,
      currency: baseDetail.currency,
      event: baseDetail.event,
      ticketType: baseDetail.ticketType,
      quantity: baseDetail.quantity,
      unitPricePaisa: baseDetail.unitPricePaisa,
      totalAmountPaisa: baseDetail.totalAmountPaisa,
      expiresAt: baseDetail.expiresAt,
      paidAt: baseDetail.paidAt,
      createdAt: baseDetail.createdAt,
      attendees: baseDetail.attendees,
      payment: payment
        ? {
            id: payment.id,
            provider: payment.provider,
            status: payment.status,
            amountPaisa: payment.amount_paisa,
            currency: 'PKR',
            merchantReference: payment.merchant_ref,
            providerReference: payment.provider_ref,
          }
        : null,
      tickets,
    };
  }

  async startPayment(
    userId: string,
    orderId: string,
  ): Promise<PayOrderResponseDto> {
    const merchantRef = generateMerchantRef();

    let createdPayment: {
      paymentId: string;
      orderId: string;
      amountPaisa: number;
      expiresAtIso: string;
      eventTitle: string;
    };

    try {
      createdPayment = await this.dataSource.transaction(async (manager) => {
        const rows = (await manager.query(
          `SELECT o.id, o.status, o.expires_at, o.total_amount_paisa,
                  e.status AS event_status, e.title AS event_title,
                  now() AS db_now
             FROM public.orders o
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1 AND o.user_id = $2
            FOR UPDATE OF o`,
          [orderId, userId],
        )) as Array<{
          id: string;
          status: OrderStatus;
          expires_at: Date;
          total_amount_paisa: number;
          event_status: EventStatus;
          event_title: string;
          db_now: Date;
        }>;

        const order = rows[0];
        if (!order) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.ORDER_NOT_FOUND,
            'Order not found.',
          );
        }

        if (
          order.status === OrderStatus.EXPIRED ||
          (order.status === OrderStatus.PENDING_PAYMENT &&
            order.expires_at.getTime() <= order.db_now.getTime())
        ) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.ORDER_EXPIRED,
            'This order has expired. Start a new checkout to continue.',
          );
        }

        if (order.status !== OrderStatus.PENDING_PAYMENT) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.ORDER_NOT_PAYABLE,
            'Only pending orders can initiate payment.',
          );
        }

        if (order.event_status !== EventStatus.PUBLISHED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.EVENT_NOT_AVAILABLE,
            'This event is no longer published for payment.',
          );
        }

        const existingPayment = (await manager.query(
          `SELECT 1 FROM public.payments WHERE order_id = $1`,
          [orderId],
        )) as Array<Record<string, unknown>>;
        if (existingPayment.length > 0) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.PAYMENT_ALREADY_STARTED,
            'A payment has already been initiated for this order.',
          );
        }

        const paymentRows = (await manager.query(
          `INSERT INTO public.payments (
             order_id, provider, merchant_ref, amount_paisa, currency, status
           )
           VALUES ($1, $2, $3, $4, 'PKR', $5)
           RETURNING id`,
          [
            orderId,
            this.paymentProvider.code,
            merchantRef,
            order.total_amount_paisa,
            PaymentStatus.INITIATED,
          ],
        )) as Array<{ id: string }>;

        const paymentRow = paymentRows[0];
        if (!paymentRow) {
          throw new Error('Failed to create payment record.');
        }

        return {
          paymentId: paymentRow.id,
          orderId,
          amountPaisa: order.total_amount_paisa,
          expiresAtIso: order.expires_at.toISOString(),
          eventTitle: order.event_title,
        };
      });
    } catch (error) {
      if (isUniqueOrderPaymentError(error)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.PAYMENT_ALREADY_STARTED,
          'A payment has already been initiated for this order.',
        );
      }
      throw error;
    }

    try {
      const redirect = await this.paymentProvider.initiate({
        orderId: createdPayment.orderId,
        paymentId: createdPayment.paymentId,
        eventTitle: createdPayment.eventTitle,
        merchantRef,
        amountPaisa: createdPayment.amountPaisa,
        currency: 'PKR',
        expiresAt: createdPayment.expiresAtIso,
      });

      return {
        paymentId: createdPayment.paymentId,
        paymentStatus: PaymentStatus.INITIATED,
        orderId: createdPayment.orderId,
        redirect,
      };
    } catch {
      await this.dataSource.transaction(async (manager) => {
        await manager.query(
          `UPDATE public.payments
              SET status = $1,
                  provider_message = $2
            WHERE id = $3 AND status = $4`,
          [
            PaymentStatus.FAILED,
            'Provider initiation failed.',
            createdPayment.paymentId,
            PaymentStatus.INITIATED,
          ],
        );
        await manager.query(
          `UPDATE public.orders
              SET status = $1
            WHERE id = $2 AND status = $3`,
          [OrderStatus.EXPIRED, createdPayment.orderId, OrderStatus.PENDING_PAYMENT],
        );
      });

      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        'Payment provider could not be reached. Please start a new checkout.',
        { orderStatus: OrderStatus.EXPIRED },
      );
    }
  }

  async handleMockCallback(payload: unknown): Promise<{
    merchantReference: string;
    paymentStatus: PaymentStatus | null;
    orderStatus: OrderStatus | null;
  }> {
    if (this.paymentProvider.code !== PaymentProviderCode.MOCK) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORDER_NOT_FOUND,
        'Mock callback endpoint is inactive.',
      );
    }

    const result = this.paymentProvider.verifyCallback(payload);
    const paymentRows = (await this.dataSource.query(
      `SELECT id FROM public.payments WHERE merchant_ref = $1`,
      [result.merchantReference],
    )) as Array<{ id: string }>;

    const paymentId = paymentRows[0]?.id;
    if (!paymentId) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORDER_NOT_FOUND,
        'Payment reference not found.',
      );
    }

    const outcome = await this.applyProviderResult(paymentId, result, 'CALLBACK');
    return {
      merchantReference: result.merchantReference,
      paymentStatus: outcome.paymentStatus,
      orderStatus: outcome.orderStatus,
    };
  }

  async handleJazzCashIngress(
    payload: unknown,
    source: 'CALLBACK' | 'BROWSER_RETURN',
  ): Promise<{
    orderId: string;
    merchantReference: string;
    paymentStatus: PaymentStatus | null;
    orderStatus: OrderStatus | null;
  }> {
    if (this.paymentProvider.code !== PaymentProviderCode.JAZZCASH) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORDER_NOT_FOUND,
        'JazzCash callback endpoint is inactive.',
      );
    }

    const result = this.paymentProvider.verifyCallback(payload);
    const paymentRows = (await this.dataSource.query(
      `SELECT id, order_id FROM public.payments WHERE merchant_ref = $1`,
      [result.merchantReference],
    )) as Array<{ id: string; order_id: string }>;

    const payment = paymentRows[0];
    if (!payment) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORDER_NOT_FOUND,
        'Payment reference not found.',
      );
    }

    const outcome = await this.applyProviderResult(payment.id, result, source);
    return {
      orderId: payment.order_id,
      merchantReference: result.merchantReference,
      paymentStatus: outcome.paymentStatus,
      orderStatus: outcome.orderStatus,
    };
  }

  /**
   * Authoritative payment-confirmation & reconciliation transition engine (02 §8.3, 03 Flow G).
   * Always acquires locks in strict order: (1) event FOR SHARE -> (2) payment FOR UPDATE -> (3) order FOR UPDATE.
   */
  async applyProviderResult(
    paymentId: string,
    result: NormalizedProviderResult,
    source: ProviderResultSource,
  ): Promise<{
    paymentStatus: PaymentStatus | null;
    orderStatus: OrderStatus | null;
  }> {
    if (result.status === NormalizedProviderStatus.UNKNOWN) {
      return { paymentStatus: null, orderStatus: null };
    }

    const baseRows = (await this.dataSource.query(
      `SELECT p.id AS payment_id, p.order_id, o.event_id
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
        WHERE p.id = $1`,
      [paymentId],
    )) as Array<{ payment_id: string; order_id: string; event_id: string }>;

    const target = baseRows[0];
    if (!target) {
      return { paymentStatus: null, orderStatus: null };
    }

    const { paymentStatus, orderStatus, notification } =
      await this.dataSource.transaction(async (manager) => {
        // 1. Shared lock on event row
        const eventStatus = await this.eventsService.lockEventStatusForShare(
          target.event_id,
          manager,
        );

        // 2. Exclusive lock on payment row
        const paymentRows = (await manager.query(
          `SELECT id, order_id, provider, merchant_ref, provider_ref,
                  amount_paisa, currency, status, provider_paid_at, verified_at
             FROM public.payments
            WHERE id = $1
            FOR UPDATE`,
          [target.payment_id],
        )) as LockedPaymentRow[];
        const payment = paymentRows[0];
        if (!payment) {
          return { paymentStatus: null, orderStatus: null, notification: null };
        }

        // 3. Exclusive lock on order row
        const orderRows = (await manager.query(
          `SELECT o.id, o.user_id, o.event_id, o.status, o.review_reason,
                  o.currency, o.total_amount_paisa, o.expires_at,
                  oi.ticket_type_id, oi.quantity,
                  e.title AS event_title, e.organization_id, now() AS db_now
             FROM public.orders o
             JOIN public.order_items oi ON oi.order_id = o.id
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1
            FOR UPDATE OF o`,
          [target.order_id],
        )) as LockedOrderRow[];
        const order = orderRows[0];
        if (!order || !eventStatus) {
          return {
            paymentStatus: payment.status,
            orderStatus: order?.status ?? null,
            notification: null,
          };
        }

        // Idempotency guard (row 7): already finalized
        if (
          payment.status === PaymentStatus.SUCCESSFUL ||
          order.status === OrderStatus.PAID ||
          order.status === OrderStatus.REFUND_PENDING ||
          order.status === OrderStatus.REFUNDED
        ) {
          return {
            paymentStatus: payment.status,
            orderStatus: order.status,
            notification: null,
          };
        }

        const sanitizedPayload = sanitizeRawPayload(result.rawPayload);

        if (result.status === NormalizedProviderStatus.SUCCESSFUL) {
          return this.handleSuccessfulResult(
            manager,
            payment,
            order,
            eventStatus,
            result,
            sanitizedPayload,
            source,
          );
        }

        if (result.status === NormalizedProviderStatus.PENDING) {
          if (payment.status === PaymentStatus.INITIATED) {
            await manager.query(
              `UPDATE public.payments
                  SET status = $1,
                      provider_ref = COALESCE($2, provider_ref),
                      last_checked_at = now(),
                      provider_message = COALESCE($3, provider_message),
                      last_provider_payload = COALESCE($4::jsonb, last_provider_payload)
                WHERE id = $5 AND status = $6`,
              [
                PaymentStatus.PENDING,
                result.providerReference ?? null,
                result.providerMessage ?? null,
                sanitizedPayload ? JSON.stringify(sanitizedPayload) : null,
                payment.id,
                PaymentStatus.INITIATED,
              ],
            );
            return {
              paymentStatus: PaymentStatus.PENDING,
              orderStatus: order.status,
              notification: null,
            };
          }
          return {
            paymentStatus: payment.status,
            orderStatus: order.status,
            notification: null,
          };
        }

        if (result.status === NormalizedProviderStatus.FAILED) {
          if (
            (payment.status === PaymentStatus.INITIATED ||
              payment.status === PaymentStatus.PENDING) &&
            (order.status === OrderStatus.PENDING_PAYMENT ||
              order.status === OrderStatus.REVIEW_REQUIRED)
          ) {
            await manager.query(
              `UPDATE public.payments
                  SET status = $1,
                      provider_ref = COALESCE($2, provider_ref),
                      last_checked_at = now(),
                      provider_message = COALESCE($3, provider_message),
                      last_provider_payload = COALESCE($4::jsonb, last_provider_payload)
                WHERE id = $5 AND status IN ('INITIATED', 'PENDING')`,
              [
                PaymentStatus.FAILED,
                result.providerReference ?? null,
                result.providerMessage ?? null,
                sanitizedPayload ? JSON.stringify(sanitizedPayload) : null,
                payment.id,
              ],
            );
            await manager.query(
              `UPDATE public.orders
                  SET status = $1
                WHERE id = $2 AND status IN ('PENDING_PAYMENT', 'REVIEW_REQUIRED')`,
              [OrderStatus.EXPIRED, order.id],
            );

            return {
              paymentStatus: PaymentStatus.FAILED,
              orderStatus: OrderStatus.EXPIRED,
              notification: {
                purchaserId: order.user_id,
                organizationId: order.organization_id,
                orderId: order.id,
                eventTitle: order.event_title,
                kind: 'PAYMENT_FAILED' as const,
              },
            };
          }
          return {
            paymentStatus: payment.status,
            orderStatus: order.status,
            notification: null,
          };
        }

        // EXPIRED or NOT_FOUND (row 10): only expire when now >= expires_at
        if (
          (result.status === NormalizedProviderStatus.EXPIRED ||
            result.status === NormalizedProviderStatus.NOT_FOUND) &&
          order.db_now.getTime() >= order.expires_at.getTime() &&
          (payment.status === PaymentStatus.INITIATED ||
            payment.status === PaymentStatus.PENDING) &&
          (order.status === OrderStatus.PENDING_PAYMENT ||
            order.status === OrderStatus.REVIEW_REQUIRED)
        ) {
          await manager.query(
            `UPDATE public.payments
                SET status = $1,
                    provider_ref = COALESCE($2, provider_ref),
                    last_checked_at = now(),
                    provider_message = COALESCE($3, provider_message),
                    last_provider_payload = COALESCE($4::jsonb, last_provider_payload)
              WHERE id = $5 AND status IN ('INITIATED', 'PENDING')`,
            [
              PaymentStatus.EXPIRED,
              result.providerReference ?? null,
              result.providerMessage ?? null,
              sanitizedPayload ? JSON.stringify(sanitizedPayload) : null,
              payment.id,
            ],
          );
          await manager.query(
            `UPDATE public.orders
                SET status = $1
              WHERE id = $2 AND status IN ('PENDING_PAYMENT', 'REVIEW_REQUIRED')`,
            [OrderStatus.EXPIRED, order.id],
          );

          return {
            paymentStatus: PaymentStatus.EXPIRED,
            orderStatus: OrderStatus.EXPIRED,
            notification: {
              purchaserId: order.user_id,
              organizationId: order.organization_id,
              orderId: order.id,
              eventTitle: order.event_title,
              kind: 'PAYMENT_FAILED' as const,
            },
          };
        }

        return {
          paymentStatus: payment.status,
          orderStatus: order.status,
          notification: null,
        };
      });

    if (notification) {
      await this.dispatchPostCommitNotification(notification);
    }

    return { paymentStatus, orderStatus };
  }

  private async handleSuccessfulResult(
    manager: EntityManager,
    payment: LockedPaymentRow,
    order: LockedOrderRow,
    eventStatus: EventStatus,
    result: NormalizedProviderResult,
    sanitizedPayload: Record<string, unknown> | null,
    source: ProviderResultSource,
  ): Promise<{
    paymentStatus: PaymentStatus;
    orderStatus: OrderStatus;
    notification: PostCommitNotificationTask | null;
  }> {
    // Row 6: Valid signature, but amount/currency/merchantRef mismatch
    if (
      result.merchantReference !== payment.merchant_ref ||
      result.amountPaisa !== payment.amount_paisa ||
      result.currency !== payment.currency
    ) {
      const alreadyAmountMismatchReview =
        order.status === OrderStatus.REVIEW_REQUIRED &&
        order.review_reason === ReviewReason.AMOUNT_MISMATCH;

      if (!alreadyAmountMismatchReview || source === 'CALLBACK') {
        this.logger.warn(
          `Payment amount/currency/reference mismatch detected for order ${order.id} (source=${source})`,
        );
      }

      const mismatchMessage =
        `Amount/currency/reference mismatch: expected ${payment.currency} ${payment.amount_paisa} (${payment.merchant_ref}), received ${result.currency ?? 'unknown'} ${result.amountPaisa ?? 'unknown'} (${result.merchantReference}).`.slice(
          0,
          255,
        );
      const mismatchEvidencePayload = {
        ...sanitizedPayload,
        verifiedMismatch: {
          expectedMerchantRef: payment.merchant_ref,
          expectedAmountPaisa: payment.amount_paisa,
          expectedCurrency: payment.currency,
          receivedMerchantRef: result.merchantReference,
          receivedAmountPaisa: result.amountPaisa ?? null,
          receivedCurrency: result.currency ?? null,
          providerReference: result.providerReference ?? null,
          providerPaidAt: result.providerPaidAt ?? null,
          source,
        },
      };

      // Persist verified provider mismatch evidence without marking payment SUCCESSFUL (FR-PAY-18).
      await manager.query(
        `UPDATE public.payments
            SET provider_ref = COALESCE($1, provider_ref),
                last_checked_at = now(),
                provider_message = $2,
                last_provider_payload = $3::jsonb
          WHERE id = $4`,
        [
          result.providerReference ?? null,
          mismatchMessage,
          JSON.stringify(mismatchEvidencePayload),
          payment.id,
        ],
      );

      await manager.query(
        `UPDATE public.orders
            SET status = $1,
                review_reason = $2,
                review_required_at = COALESCE(review_required_at, now())
          WHERE id = $3 AND status IN ('PENDING_PAYMENT', 'EXPIRED', 'REVIEW_REQUIRED')`,
        [OrderStatus.REVIEW_REQUIRED, ReviewReason.AMOUNT_MISMATCH, order.id],
      );

      return {
        paymentStatus: payment.status,
        orderStatus: OrderStatus.REVIEW_REQUIRED,
        notification: alreadyAmountMismatchReview
          ? null
          : {
              purchaserId: order.user_id,
              organizationId: order.organization_id,
              orderId: order.id,
              eventTitle: order.event_title,
              kind: 'ORDER_REVIEW_REQUIRED',
              reviewReason: ReviewReason.AMOUNT_MISMATCH,
            },
      };
    }

    const trustedPaidAt =
      result.providerPaidAt &&
      !Number.isNaN(new Date(result.providerPaidAt).getTime())
        ? new Date(result.providerPaidAt)
        : null;

    await manager.query(
      `UPDATE public.payments
          SET status = $1,
              provider_ref = COALESCE($2, provider_ref),
              provider_paid_at = $3,
              verified_at = now(),
              last_checked_at = now(),
              provider_message = COALESCE($4, provider_message),
              last_provider_payload = COALESCE($5::jsonb, last_provider_payload)
        WHERE id = $6 AND status IN ('INITIATED', 'PENDING', 'FAILED', 'EXPIRED')`,
      [
        PaymentStatus.SUCCESSFUL,
        result.providerReference ?? null,
        trustedPaidAt,
        result.providerMessage ?? null,
        sanitizedPayload ? JSON.stringify(sanitizedPayload) : null,
        payment.id,
      ],
    );

    const wasClosedOrExpired =
      payment.status === PaymentStatus.FAILED ||
      payment.status === PaymentStatus.EXPIRED ||
      order.status === OrderStatus.EXPIRED;

    if (wasClosedOrExpired) {
      await manager.query(
        `UPDATE public.orders
            SET status = $1,
                review_reason = $2,
                review_required_at = COALESCE(review_required_at, now())
          WHERE id = $3 AND status IN ('PENDING_PAYMENT', 'EXPIRED', 'REVIEW_REQUIRED')`,
        [OrderStatus.REVIEW_REQUIRED, ReviewReason.LATE_PAYMENT, order.id],
      );
      return {
        paymentStatus: PaymentStatus.SUCCESSFUL,
        orderStatus: OrderStatus.REVIEW_REQUIRED,
        notification: {
          purchaserId: order.user_id,
          organizationId: order.organization_id,
          orderId: order.id,
          eventTitle: order.event_title,
          kind: 'ORDER_REVIEW_REQUIRED',
          reviewReason: ReviewReason.LATE_PAYMENT,
        },
      };
    }

    if (eventStatus !== EventStatus.PUBLISHED) {
      await manager.query(
        `UPDATE public.orders
            SET status = $1,
                review_reason = $2,
                review_required_at = COALESCE(review_required_at, now())
          WHERE id = $3 AND status IN ('PENDING_PAYMENT', 'EXPIRED', 'REVIEW_REQUIRED')`,
        [OrderStatus.REVIEW_REQUIRED, ReviewReason.EVENT_CANCELLED, order.id],
      );
      return {
        paymentStatus: PaymentStatus.SUCCESSFUL,
        orderStatus: OrderStatus.REVIEW_REQUIRED,
        notification: {
          purchaserId: order.user_id,
          organizationId: order.organization_id,
          orderId: order.id,
          eventTitle: order.event_title,
          kind: 'ORDER_REVIEW_REQUIRED',
          reviewReason: ReviewReason.EVENT_CANCELLED,
        },
      };
    }

    const effectivePaidMs = trustedPaidAt
      ? trustedPaidAt.getTime()
      : order.db_now.getTime();
    if (effectivePaidMs > order.expires_at.getTime()) {
      await manager.query(
        `UPDATE public.orders
            SET status = $1,
                review_reason = $2,
                review_required_at = COALESCE(review_required_at, now())
          WHERE id = $3 AND status IN ('PENDING_PAYMENT', 'EXPIRED', 'REVIEW_REQUIRED')`,
        [OrderStatus.REVIEW_REQUIRED, ReviewReason.LATE_PAYMENT, order.id],
      );
      return {
        paymentStatus: PaymentStatus.SUCCESSFUL,
        orderStatus: OrderStatus.REVIEW_REQUIRED,
        notification: {
          purchaserId: order.user_id,
          organizationId: order.organization_id,
          orderId: order.id,
          eventTitle: order.event_title,
          kind: 'ORDER_REVIEW_REQUIRED',
          reviewReason: ReviewReason.LATE_PAYMENT,
        },
      };
    }

    // Atomic inventory increment under shared event lock & payment/order locks
    const allocated = await this.eventsService.allocateTicketInventory(
      order.ticket_type_id,
      order.quantity,
      manager,
    );
    if (!allocated) {
      await manager.query(
        `UPDATE public.orders
            SET status = $1,
                review_reason = $2,
                review_required_at = COALESCE(review_required_at, now())
          WHERE id = $3 AND status IN ('PENDING_PAYMENT', 'EXPIRED', 'REVIEW_REQUIRED')`,
        [OrderStatus.REVIEW_REQUIRED, ReviewReason.OUT_OF_STOCK, order.id],
      );
      return {
        paymentStatus: PaymentStatus.SUCCESSFUL,
        orderStatus: OrderStatus.REVIEW_REQUIRED,
        notification: {
          purchaserId: order.user_id,
          organizationId: order.organization_id,
          orderId: order.id,
          eventTitle: order.event_title,
          kind: 'ORDER_REVIEW_REQUIRED',
          reviewReason: ReviewReason.OUT_OF_STOCK,
        },
      };
    }

    await this.ticketsService.issueTicketsForOrder(order.id, manager);
    await manager.query(
      `UPDATE public.orders
          SET status = $1,
              paid_at = now()
        WHERE id = $2 AND status IN ('PENDING_PAYMENT', 'REVIEW_REQUIRED')`,
      [OrderStatus.PAID, order.id],
    );

    return {
      paymentStatus: PaymentStatus.SUCCESSFUL,
      orderStatus: OrderStatus.PAID,
      notification: {
        purchaserId: order.user_id,
        organizationId: order.organization_id,
        orderId: order.id,
        eventTitle: order.event_title,
        kind:
          source === 'ORGANIZER_RECHECK'
            ? 'REVIEW_TICKETS_ISSUED'
            : 'TICKET_PURCHASED',
      },
    };
  }

  async listEventOrders(
    organizationId: string,
    eventId: string,
    callerUserId: string,
    query: OrgEventOrdersQueryDto,
  ): Promise<{ items: OrgOrderViewDto[]; meta: PaginationMeta }> {
    await this.eventsService.verifyOrgAdminMembership(organizationId, callerUserId);
    await this.eventsService.assertEventBelongsToOrg(organizationId, eventId);

    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const params: unknown[] = query.status
      ? [eventId, organizationId, query.status]
      : [eventId, organizationId];
    const statusSql = query.status ? 'AND o.status = $3' : '';

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.orders o
         JOIN public.events e ON e.id = o.event_id
        WHERE o.event_id = $1 AND e.organization_id = $2 ${statusSql}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `${ORG_ORDER_SELECT_COLUMNS}
        WHERE o.event_id = $1 AND e.organization_id = $2 ${statusSql}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    )) as OrgOrderRow[];

    return {
      items: rows.map(toOrgOrderView),
      meta: { page, limit, total },
    };
  }

  async listNeedsReviewOrders(
    organizationId: string,
    callerUserId: string,
    query: OrgNeedsReviewQueryDto,
  ): Promise<{ items: OrgOrderViewDto[]; meta: PaginationMeta }> {
    await this.eventsService.verifyOrgAdminMembership(organizationId, callerUserId);

    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const params: unknown[] = query.status
      ? [organizationId, query.status]
      : [organizationId];
    const statusFilter = query.status
      ? 'AND o.status = $2'
      : `AND o.status IN ('REVIEW_REQUIRED', 'REFUND_PENDING')`;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.orders o
         JOIN public.events e ON e.id = o.event_id
        WHERE e.organization_id = $1 ${statusFilter}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `${ORG_ORDER_SELECT_COLUMNS}
        WHERE e.organization_id = $1 ${statusFilter}
        ORDER BY o.review_required_at DESC NULLS LAST, o.created_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    )) as OrgOrderRow[];

    return {
      items: rows.map(toOrgOrderView),
      meta: { page, limit, total },
    };
  }

  async recheckOrderPayment(
    organizationId: string,
    orderId: string,
    callerUserId: string,
  ): Promise<OrgOrderViewDto> {
    await this.eventsService.verifyOrgAdminMembership(organizationId, callerUserId);
    const orgOrder = await this.loadOrgOrderRow(organizationId, orderId);

    if (orgOrder.status !== OrderStatus.REVIEW_REQUIRED) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.ORDER_NOT_REVIEW_REQUIRED,
        'Only REVIEW_REQUIRED orders can re-check payment status.',
      );
    }

    const paymentRows = (await this.dataSource.query(
      `SELECT id, order_id, merchant_ref, provider_ref, amount_paisa, currency
         FROM public.payments
        WHERE order_id = $1`,
      [orderId],
    )) as Array<{
      id: string;
      order_id: string;
      merchant_ref: string;
      provider_ref: string | null;
      amount_paisa: number;
      currency: string;
    }>;

    const payment = paymentRows[0];
    if (!payment) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.PAYMENT_NOT_SUCCESSFUL,
        'No payment record exists for this order.',
      );
    }

    let providerResult: NormalizedProviderResult;
    try {
      providerResult = await this.paymentProvider.getStatus({
        paymentId: payment.id,
        orderId: payment.order_id,
        merchantRef: payment.merchant_ref,
        providerRef: payment.provider_ref,
        amountPaisa: payment.amount_paisa,
        currency: 'PKR',
      });
    } catch {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        'Payment provider could not be reached right now.',
      );
    }

    if (providerResult.status === NormalizedProviderStatus.UNKNOWN) {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        'Payment provider returned an unknown status.',
      );
    }

    await this.applyProviderResult(
      payment.id,
      providerResult,
      'ORGANIZER_RECHECK',
    );
    return toOrgOrderView(await this.loadOrgOrderRow(organizationId, orderId));
  }

  async issueTicketsForReviewOrder(
    organizationId: string,
    orderId: string,
    callerUserId: string,
  ): Promise<OrgOrderViewDto> {
    const { view, notification } = await this.dataSource.transaction(
      async (manager) => {
        await this.eventsService.verifyOrgAdminMembership(
          organizationId,
          callerUserId,
          manager,
        );

        const baseRows = (await manager.query(
          `SELECT o.event_id
             FROM public.orders o
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1 AND e.organization_id = $2`,
          [orderId, organizationId],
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
        const eventStatus = await this.eventsService.lockEventStatusForShare(
          base.event_id,
          manager,
        );
        const paymentRows = (await manager.query(
          `SELECT id, status FROM public.payments WHERE order_id = $1 FOR UPDATE`,
          [orderId],
        )) as Array<{ id: string; status: PaymentStatus }>;
        const payment = paymentRows[0];

        const orderRows = (await manager.query(
          `SELECT o.id, o.user_id, o.event_id, o.status, o.expires_at, o.total_amount_paisa,
                  oi.ticket_type_id, oi.quantity, e.title AS event_title
             FROM public.orders o
             JOIN public.order_items oi ON oi.order_id = o.id
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1
            FOR UPDATE OF o`,
          [orderId],
        )) as Array<{
          id: string;
          user_id: string;
          event_id: string;
          status: OrderStatus;
          expires_at: Date;
          total_amount_paisa: number;
          ticket_type_id: string;
          quantity: number;
          event_title: string;
        }>;
        const order = orderRows[0];
        if (!order) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.ORDER_NOT_FOUND,
            'Order not found.',
          );
        }

        if (order.status !== OrderStatus.REVIEW_REQUIRED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.ORDER_NOT_REVIEW_REQUIRED,
            'Only REVIEW_REQUIRED orders can issue tickets manually.',
          );
        }

        if (!payment || payment.status !== PaymentStatus.SUCCESSFUL) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.PAYMENT_NOT_SUCCESSFUL,
            'Tickets can only be issued after a verified SUCCESSFUL payment.',
          );
        }

        if (eventStatus !== EventStatus.PUBLISHED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.EVENT_NOT_AVAILABLE,
            'Tickets cannot be issued for a non-published event.',
          );
        }

        const allocated = await this.eventsService.allocateTicketInventory(
          order.ticket_type_id,
          order.quantity,
          manager,
        );
        if (!allocated) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.OUT_OF_STOCK,
            'Not enough remaining ticket stock to issue tickets for this order.',
          );
        }

        await this.ticketsService.issueTicketsForOrder(order.id, manager);
        await manager.query(
          `UPDATE public.orders
              SET status = $1,
                  paid_at = now()
            WHERE id = $2 AND status = $3`,
          [OrderStatus.PAID, order.id, OrderStatus.REVIEW_REQUIRED],
        );

        const refreshed = await this.loadOrgOrderRow(
          organizationId,
          orderId,
          manager,
        );

        return {
          view: toOrgOrderView(refreshed),
          notification: {
            purchaserId: order.user_id,
            organizationId,
            orderId: order.id,
            eventTitle: order.event_title,
            kind: 'REVIEW_TICKETS_ISSUED' as const,
          },
        };
      },
    );

    await this.dispatchPostCommitNotification(notification);
    return view;
  }

  async startManualRefund(
    organizationId: string,
    orderId: string,
    callerUserId: string,
  ): Promise<OrgOrderViewDto> {
    const { view, notification } = await this.dataSource.transaction(
      async (manager) => {
        await this.eventsService.verifyOrgAdminMembership(
          organizationId,
          callerUserId,
          manager,
        );

        const baseRows = (await manager.query(
          `SELECT o.event_id
             FROM public.orders o
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1 AND e.organization_id = $2`,
          [orderId, organizationId],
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
        const paymentRows = (await manager.query(
          `SELECT id, status, last_provider_payload
             FROM public.payments
            WHERE order_id = $1
            FOR UPDATE`,
          [orderId],
        )) as Array<{
          id: string;
          status: PaymentStatus;
          last_provider_payload: Record<string, unknown> | null;
        }>;
        const payment = paymentRows[0];

        const orderRows = (await manager.query(
          `SELECT o.id, o.user_id, o.status, o.review_reason, e.title AS event_title
             FROM public.orders o
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1
            FOR UPDATE OF o`,
          [orderId],
        )) as Array<{
          id: string;
          user_id: string;
          status: OrderStatus;
          review_reason: ReviewReason | null;
          event_title: string;
        }>;

        const order = orderRows[0];
        if (!order) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.ORDER_NOT_FOUND,
            'Order not found.',
          );
        }

        if (order.status !== OrderStatus.REVIEW_REQUIRED) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.ORDER_NOT_REVIEW_REQUIRED,
            'Refunds can only be started for REVIEW_REQUIRED orders.',
          );
        }

        const hasVerifiedAmountMismatchEvidence =
          order.review_reason === ReviewReason.AMOUNT_MISMATCH &&
          payment?.last_provider_payload !== null &&
          payment?.last_provider_payload !== undefined;

        if (
          payment?.status !== PaymentStatus.SUCCESSFUL &&
          !hasVerifiedAmountMismatchEvidence
        ) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.PAYMENT_NOT_SUCCESSFUL,
            'Only verified SUCCESSFUL or verified amount-mismatch payments can be marked for refund.',
          );
        }

        await manager.query(
          `UPDATE public.orders
              SET status = $1
            WHERE id = $2 AND status = $3`,
          [OrderStatus.REFUND_PENDING, order.id, OrderStatus.REVIEW_REQUIRED],
        );

        await manager.query(
          `INSERT INTO public.order_refunds (order_id) VALUES ($1)
           ON CONFLICT (order_id) DO NOTHING`,
          [order.id],
        );

        const refreshed = await this.loadOrgOrderRow(
          organizationId,
          orderId,
          manager,
        );

        return {
          view: toOrgOrderView(refreshed),
          notification: {
            purchaserId: order.user_id,
            organizationId,
            orderId: order.id,
            eventTitle: order.event_title,
            kind: 'REVIEW_REFUND_STARTED' as const,
          },
        };
      },
    );

    await this.dispatchPostCommitNotification(notification);
    return view;
  }

  async markRefundCompleted(
    organizationId: string,
    orderId: string,
    callerUserId: string,
    dto: MarkRefundedDto,
  ): Promise<OrgOrderViewDto> {
    const { view, notification } = await this.dataSource.transaction(
      async (manager) => {
        await this.eventsService.verifyOrgAdminMembership(
          organizationId,
          callerUserId,
          manager,
        );

        const orderRows = (await manager.query(
          `SELECT o.id, o.user_id, o.status, e.title AS event_title
             FROM public.orders o
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1 AND e.organization_id = $2
            FOR UPDATE OF o`,
          [orderId, organizationId],
        )) as Array<{
          id: string;
          user_id: string;
          status: OrderStatus;
          event_title: string;
        }>;

        const order = orderRows[0];
        if (!order) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.ORDER_NOT_FOUND,
            'Order not found.',
          );
        }

        if (order.status !== OrderStatus.REFUND_PENDING) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.INVALID_TRANSITION,
            'Order must be in REFUND_PENDING state before marking refunded.',
          );
        }

        const trimmedNote = dto.note?.trim() ?? null;
        await manager.query(
          `UPDATE public.order_refunds
              SET refund_reference = $1,
                  note = $2,
                  resolved_by = $3,
                  resolved_at = now()
            WHERE order_id = $4 AND refund_reference IS NULL`,
          [
            dto.refundReference.trim(),
            trimmedNote && trimmedNote.length > 0 ? trimmedNote : null,
            callerUserId,
            order.id,
          ],
        );

        await manager.query(
          `UPDATE public.orders
              SET status = $1
            WHERE id = $2 AND status = $3`,
          [OrderStatus.REFUNDED, order.id, OrderStatus.REFUND_PENDING],
        );

        const refreshed = await this.loadOrgOrderRow(
          organizationId,
          orderId,
          manager,
        );

        return {
          view: toOrgOrderView(refreshed),
          notification: {
            purchaserId: order.user_id,
            organizationId,
            orderId: order.id,
            eventTitle: order.event_title,
            kind: 'REVIEW_REFUNDED' as const,
          },
        };
      },
    );

    await this.dispatchPostCommitNotification(notification);
    return view;
  }

  /**
   * Executes one reconciliation pass (02 §10, 03 Flow H):
   * 1) Polls up to 20 leased unresolved payments due per 1m/5m cadence
   * 2) Expires abandoned PENDING_PAYMENT orders with no payment row past expires_at
   * 3) Marks unresolved orders older than expires_at + 60m as REVIEW_REQUIRED (PENDING_TIMEOUT)
   */
  async runReconciliationPass(): Promise<void> {
    const leasedPayments = (await this.dataSource.query(
      `UPDATE public.payments
          SET last_checked_at = now()
        WHERE id IN (
          SELECT p.id
            FROM public.payments p
            JOIN public.orders o ON o.id = p.order_id
           WHERE p.status IN ('INITIATED', 'PENDING')
             AND o.status IN ('PENDING_PAYMENT', 'REVIEW_REQUIRED')
             AND o.expires_at < now()
             AND (
               p.last_checked_at IS NULL
               OR p.last_checked_at < now() - CASE
                 WHEN now() < o.expires_at + interval '60 minutes'
                   THEN interval '1 minute'
                 ELSE interval '5 minutes'
               END
             )
           ORDER BY p.last_checked_at NULLS FIRST
           LIMIT 20
             FOR UPDATE OF p SKIP LOCKED
        )
      RETURNING id, order_id, merchant_ref, provider_ref, amount_paisa, currency`,
    )) as [
      Array<{
        id: string;
        order_id: string;
        merchant_ref: string;
        provider_ref: string | null;
        amount_paisa: number;
        currency: string;
      }>,
      number,
    ];

    for (const row of leasedPayments[0]) {
      try {
        const result = await this.paymentProvider.getStatus({
          paymentId: row.id,
          orderId: row.order_id,
          merchantRef: row.merchant_ref,
          providerRef: row.provider_ref,
          amountPaisa: row.amount_paisa,
          currency: 'PKR',
        });
        if (result.status !== NormalizedProviderStatus.UNKNOWN) {
          await this.applyProviderResult(
            row.id,
            result,
            'RECONCILIATION_JOB',
          );
        }
      } catch {
        // Provider unreachable during reconciliation leaves state unchanged for next cycle.
      }
    }

    // Close expired PENDING_PAYMENT orders that have no payment row at all (after 1-minute safety margin).
    await this.dataSource.query(
      `UPDATE public.orders o
          SET status = $1
        WHERE o.status = $2
          AND o.expires_at < now() - interval '1 minute'
          AND NOT EXISTS (
            SELECT 1 FROM public.payments p WHERE p.order_id = o.id
          )`,
      [OrderStatus.EXPIRED, OrderStatus.PENDING_PAYMENT],
    );

    // Move payments still INITIATED/PENDING 60 minutes past order expiry to REVIEW_REQUIRED (PENDING_TIMEOUT).
    const timedOutRows = (await this.dataSource.query(
      `UPDATE public.orders o
          SET status = $1,
              review_reason = $2,
              review_required_at = COALESCE(review_required_at, now())
         FROM public.payments p,
              public.events e
        WHERE p.order_id = o.id
          AND e.id = o.event_id
          AND o.status = $3
          AND o.expires_at < now() - interval '60 minutes'
          AND p.status IN ('INITIATED', 'PENDING')
      RETURNING o.id AS order_id, o.user_id AS purchaser_id, e.organization_id, e.title AS event_title`,
      [
        OrderStatus.REVIEW_REQUIRED,
        ReviewReason.PENDING_TIMEOUT,
        OrderStatus.PENDING_PAYMENT,
      ],
    )) as [
      Array<{
        order_id: string;
        purchaser_id: string;
        organization_id: string;
        event_title: string;
      }>,
      number,
    ];

    for (const item of timedOutRows[0]) {
      await this.dispatchPostCommitNotification({
        purchaserId: item.purchaser_id,
        organizationId: item.organization_id,
        orderId: item.order_id,
        eventTitle: item.event_title,
        kind: 'ORDER_REVIEW_REQUIRED',
        reviewReason: ReviewReason.PENDING_TIMEOUT,
      });
    }
  }

  private async loadOrgOrderRow(
    organizationId: string,
    orderId: string,
    manager?: EntityManager,
  ): Promise<OrgOrderRow> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `${ORG_ORDER_SELECT_COLUMNS}
        WHERE o.id = $1 AND e.organization_id = $2`,
      [orderId, organizationId],
    )) as OrgOrderRow[];

    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORDER_NOT_FOUND,
        'Order not found.',
      );
    }
    return row;
  }

  private async dispatchPostCommitNotification(
    task: PostCommitNotificationTask,
  ): Promise<void> {
    switch (task.kind) {
      case 'TICKET_PURCHASED':
        await this.notificationsService.notifyUsers([task.purchaserId], {
          type: NotificationType.TICKET_PURCHASED,
          title: `Tickets issued: ${task.eventTitle}`,
          body: `Your payment for "${task.eventTitle}" succeeded and your QR tickets are ready.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        await this.notificationsService.notifyOrgAdmins(task.organizationId, {
          type: NotificationType.TICKET_PURCHASED,
          title: `New ticket order: ${task.eventTitle}`,
          body: `A paid order for "${task.eventTitle}" was completed.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        break;
      case 'REVIEW_TICKETS_ISSUED':
        await this.notificationsService.notifyUsers([task.purchaserId], {
          type: NotificationType.REVIEW_TICKETS_ISSUED,
          title: `Tickets issued: ${task.eventTitle}`,
          body: `Your reviewed order for "${task.eventTitle}" was approved and tickets were issued.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        break;
      case 'PAYMENT_FAILED':
        await this.notificationsService.notifyUsers([task.purchaserId], {
          type: NotificationType.PAYMENT_FAILED,
          title: `Payment unsuccessful: ${task.eventTitle}`,
          body: `Your payment for "${task.eventTitle}" did not complete and the order expired.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        break;
      case 'ORDER_REVIEW_REQUIRED':
        await this.notificationsService.notifyUsers([task.purchaserId], {
          type: NotificationType.ORDER_REVIEW_REQUIRED,
          title: `Order under review: ${task.eventTitle}`,
          body: `Your order for "${task.eventTitle}" requires organizer review.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        await this.notificationsService.notifyOrgAdmins(task.organizationId, {
          type: NotificationType.ORDER_REVIEW_REQUIRED,
          title: `Order needs review: ${task.eventTitle}`,
          body: `An order for "${task.eventTitle}" moved to review (${task.reviewReason ?? 'REVIEW_REQUIRED'}).`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        break;
      case 'REVIEW_REFUND_STARTED':
        await this.notificationsService.notifyUsers([task.purchaserId], {
          type: NotificationType.REVIEW_REFUND_STARTED,
          title: `Manual refund started: ${task.eventTitle}`,
          body: `The organizer initiated a manual refund for your "${task.eventTitle}" order.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        break;
      case 'REVIEW_REFUNDED':
        await this.notificationsService.notifyUsers([task.purchaserId], {
          type: NotificationType.REVIEW_REFUNDED,
          title: `Refund completed: ${task.eventTitle}`,
          body: `Your refund for "${task.eventTitle}" has been marked completed by the organizer.`,
          refType: NotificationRefType.ORDER,
          refId: task.orderId,
        });
        break;
    }
  }
}
