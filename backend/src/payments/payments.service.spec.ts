import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { EventStatus } from '../events/events.enums.js';
import { type EventsService } from '../events/events.service.js';
import { type NotificationsService } from '../notifications/notifications.service.js';
import {
  OrderStatus,
  PaymentStatus,
  ReviewReason,
} from '../orders/orders.enums.js';
import { type OrdersService } from '../orders/orders.service.js';
import { type TicketsService } from '../tickets/tickets.service.js';
import { NormalizedProviderStatus, PaymentProviderCode } from './payments.enums.js';
import { PaymentsService } from './payments.service.js';
import { type PaymentProvider } from './providers/payment-provider.interface.js';

describe('PaymentsService', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const orgId = '660e8400-e29b-41d4-a716-446655440001';
  const eventId = '770e8400-e29b-41d4-a716-446655440002';
  const ticketTypeId = '880e8400-e29b-41d4-a716-446655440003';
  const orderId = '990e8400-e29b-41d4-a716-446655440004';
  const paymentId = 'aa0e8400-e29b-41d4-a716-446655440005';

  let manager: { query: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let ordersService: { getMyOrderDetails: ReturnType<typeof vi.fn> };
  let eventsService: {
    lockEventStatusForShare: ReturnType<typeof vi.fn>;
    allocateTicketInventory: ReturnType<typeof vi.fn>;
    verifyOrgAdminMembership: ReturnType<typeof vi.fn>;
    assertEventBelongsToOrg: ReturnType<typeof vi.fn>;
  };
  let ticketsService: {
    issueTicketsForOrder: ReturnType<typeof vi.fn>;
    listTicketsForOrder: ReturnType<typeof vi.fn>;
  };
  let notificationsService: {
    notifyUsers: ReturnType<typeof vi.fn>;
    notifyOrgAdmins: ReturnType<typeof vi.fn>;
  };
  let paymentProvider: {
    code: typeof PaymentProviderCode.MOCK;
    initiate: ReturnType<typeof vi.fn>;
    verifyCallback: ReturnType<typeof vi.fn>;
    getStatus: ReturnType<typeof vi.fn>;
  };
  let service: PaymentsService;

  beforeEach(() => {
    manager = { query: vi.fn() };
    dataSource = {
      query: vi.fn(),
      transaction: vi.fn(
        async (cb: (txManager: EntityManager) => Promise<unknown>) =>
          cb(manager as unknown as EntityManager),
      ),
    };
    ordersService = { getMyOrderDetails: vi.fn() };
    eventsService = {
      lockEventStatusForShare: vi.fn().mockResolvedValue(EventStatus.PUBLISHED),
      allocateTicketInventory: vi.fn().mockResolvedValue(true),
      verifyOrgAdminMembership: vi.fn().mockResolvedValue(undefined),
      assertEventBelongsToOrg: vi.fn().mockResolvedValue(undefined),
    };
    ticketsService = {
      issueTicketsForOrder: vi.fn().mockResolvedValue(2),
      listTicketsForOrder: vi.fn().mockResolvedValue([]),
    };
    notificationsService = {
      notifyUsers: vi.fn().mockResolvedValue(undefined),
      notifyOrgAdmins: vi.fn().mockResolvedValue(undefined),
    };
    paymentProvider = {
      code: PaymentProviderCode.MOCK,
      initiate: vi.fn(),
      verifyCallback: vi.fn(),
      getStatus: vi.fn(),
    };

    service = new PaymentsService(
      dataSource as unknown as DataSource,
      ordersService as unknown as OrdersService,
      eventsService as unknown as EventsService,
      ticketsService as unknown as TicketsService,
      notificationsService as unknown as NotificationsService,
      paymentProvider as unknown as PaymentProvider,
    );
  });

  it('expires payment and order when provider.initiate fails and throws 503 PAYMENT_PROVIDER_UNAVAILABLE', async () => {
    const future = new Date(Date.now() + 10 * 60 * 1000);
    manager.query
      .mockResolvedValueOnce([
        {
          id: orderId,
          status: OrderStatus.PENDING_PAYMENT,
          expires_at: future,
          total_amount_paisa: 150000,
          event_status: EventStatus.PUBLISHED,
          event_title: 'Tech Summit',
          db_now: new Date(),
        },
      ])
      .mockResolvedValueOnce([]) // no existing payment
      .mockResolvedValueOnce([{ id: paymentId }]) // insert payment
      .mockResolvedValueOnce([]) // update payment FAILED
      .mockResolvedValueOnce([]); // update order EXPIRED

    paymentProvider.initiate.mockRejectedValueOnce(new Error('Provider down'));

    try {
      await service.startPayment(userId, orderId);
      expect.unreachable('Expected PAYMENT_PROVIDER_UNAVAILABLE');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appErr = error as AppException;
      expect(appErr.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(appErr.errorCode).toBe(ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE);
      expect(appErr.details).toEqual({ orderStatus: OrderStatus.EXPIRED });
    }
  });

  it('handles AMOUNT_MISMATCH without modifying payment and moves order to REVIEW_REQUIRED', async () => {
    const expiresAt = new Date('2027-01-01T12:15:00.000Z');
    dataSource.query.mockResolvedValueOnce([
      { payment_id: paymentId, order_id: orderId, event_id: eventId },
    ]);
    manager.query
      .mockResolvedValueOnce([
        {
          id: paymentId,
          order_id: orderId,
          provider: PaymentProviderCode.MOCK,
          merchant_ref: 'EV-123',
          provider_ref: null,
          amount_paisa: 300000,
          currency: 'PKR',
          status: PaymentStatus.INITIATED,
          provider_paid_at: null,
          verified_at: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: orderId,
          user_id: userId,
          event_id: eventId,
          status: OrderStatus.PENDING_PAYMENT,
          currency: 'PKR',
          total_amount_paisa: 300000,
          expires_at: expiresAt,
          ticket_type_id: ticketTypeId,
          quantity: 2,
          event_title: 'Summit',
          organization_id: orgId,
          db_now: new Date('2027-01-01T12:05:00.000Z'),
        },
      ])
      .mockResolvedValueOnce([]);

    const res = await service.applyProviderResult(
      paymentId,
      {
        status: NormalizedProviderStatus.SUCCESSFUL,
        merchantReference: 'EV-123',
        amountPaisa: 100, // tampered mismatch
        currency: 'PKR',
      },
      'CALLBACK',
    );

    expect(res).toEqual({
      paymentStatus: PaymentStatus.INITIATED,
      orderStatus: OrderStatus.REVIEW_REQUIRED,
    });
    expect(ticketsService.issueTicketsForOrder).not.toHaveBeenCalled();
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('SET status = $1'),
      [OrderStatus.REVIEW_REQUIRED, ReviewReason.AMOUNT_MISMATCH, orderId],
    );
  });

  it('returns stored result idempotently if payment is already SUCCESSFUL', async () => {
    dataSource.query.mockResolvedValueOnce([
      { payment_id: paymentId, order_id: orderId, event_id: eventId },
    ]);
    manager.query
      .mockResolvedValueOnce([
        {
          id: paymentId,
          order_id: orderId,
          provider: PaymentProviderCode.MOCK,
          merchant_ref: 'EV-123',
          provider_ref: 'MOCK-1',
          amount_paisa: 300000,
          currency: 'PKR',
          status: PaymentStatus.SUCCESSFUL,
          provider_paid_at: new Date(),
          verified_at: new Date(),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: orderId,
          user_id: userId,
          event_id: eventId,
          status: OrderStatus.PAID,
          currency: 'PKR',
          total_amount_paisa: 300000,
          expires_at: new Date(),
          ticket_type_id: ticketTypeId,
          quantity: 2,
          event_title: 'Summit',
          organization_id: orgId,
          db_now: new Date(),
        },
      ]);

    const res = await service.applyProviderResult(
      paymentId,
      {
        status: NormalizedProviderStatus.SUCCESSFUL,
        merchantReference: 'EV-123',
        amountPaisa: 300000,
        currency: 'PKR',
      },
      'CALLBACK',
    );

    expect(res).toEqual({
      paymentStatus: PaymentStatus.SUCCESSFUL,
      orderStatus: OrderStatus.PAID,
    });
    expect(eventsService.allocateTicketInventory).not.toHaveBeenCalled();
    expect(ticketsService.issueTicketsForOrder).not.toHaveBeenCalled();
    expect(notificationsService.notifyUsers).not.toHaveBeenCalled();
  });
});
