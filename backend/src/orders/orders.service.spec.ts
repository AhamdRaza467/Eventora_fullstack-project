import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { EventStatus } from '../events/events.enums.js';
import {
  type CheckoutContext,
  EventsService,
} from '../events/events.service.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { OrderStatus, PaymentStatus } from './orders.enums.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const eventId = '770e8400-e29b-41d4-a716-446655440002';
  const ticketTypeId = '880e8400-e29b-41d4-a716-446655440003';
  const orderId = '990e8400-e29b-41d4-a716-446655440004';

  let manager: { query: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let eventsService: {
    lockAndReadCheckoutContext: ReturnType<typeof vi.fn>;
    lockEventStatusForShare: ReturnType<typeof vi.fn>;
  };
  let service: OrdersService;

  const baseContext = (
    overrides: Partial<CheckoutContext> = {},
  ): CheckoutContext => ({
    eventId,
    eventTitle: 'Developer Summit',
    eventStartTime: new Date('2027-03-15T09:00:00.000Z'),
    eventEndTime: new Date('2027-03-15T17:00:00.000Z'),
    eventVenue: 'Auditorium A',
    eventStatus: EventStatus.PUBLISHED,
    orgStatus: OrganizationStatus.ACTIVE,
    ticketTypeId,
    ticketTypeName: 'General Admission',
    pricePaisa: 150000,
    available: 100,
    salesStartAt: null,
    salesEndAt: null,
    dbNow: new Date('2026-12-12T12:00:00.000Z'),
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
    eventsService = {
      lockAndReadCheckoutContext: vi.fn().mockResolvedValue(baseContext()),
      lockEventStatusForShare: vi.fn().mockResolvedValue(EventStatus.PUBLISHED),
    };
    service = new OrdersService(
      dataSource as unknown as DataSource,
      eventsService as unknown as EventsService,
    );
  });

  it('rejects attendee count mismatch before opening a database transaction', async () => {
    try {
      await service.createCheckoutOrder(userId, {
        eventId,
        ticketTypeId,
        quantity: 2,
        attendees: [{ name: 'Ali Khan' }],
      });
      expect.unreachable('Expected VALIDATION_FAILED');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect((error as AppException).errorCode).toBe(ErrorCode.VALIDATION_FAILED);
    }
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('enforces eligibility error priority order (draft, ended, suspended, missing tier, sales window, stock, unresolved payment)', async () => {
    const dto = {
      eventId,
      ticketTypeId,
      quantity: 2,
      attendees: [{ name: 'Ali' }, { name: 'Sara' }],
    };

    // 1a. Draft event -> 404 EVENT_NOT_FOUND
    manager.query.mockResolvedValue([]);
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(
      baseContext({ eventStatus: EventStatus.DRAFT }),
    );
    await expect(service.createCheckoutOrder(userId, dto)).rejects.toMatchObject({
      errorCode: ErrorCode.EVENT_NOT_FOUND,
    });

    // 1b. Already ended event -> 409 EVENT_NOT_AVAILABLE
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(
      baseContext({
        eventEndTime: new Date('2026-12-12T11:59:00.000Z'),
      }),
    );
    await expect(service.createCheckoutOrder(userId, dto)).rejects.toMatchObject({
      errorCode: ErrorCode.EVENT_NOT_AVAILABLE,
    });

    // 2. Suspended organization -> 409 ORGANIZATION_SUSPENDED
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(
      baseContext({ orgStatus: OrganizationStatus.SUSPENDED }),
    );
    await expect(service.createCheckoutOrder(userId, dto)).rejects.toMatchObject({
      errorCode: ErrorCode.ORGANIZATION_SUSPENDED,
    });

    // 3a. Missing ticket type -> 404 TICKET_TYPE_NOT_FOUND
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(
      baseContext({ ticketTypeId: null, pricePaisa: null }),
    );
    await expect(service.createCheckoutOrder(userId, dto)).rejects.toMatchObject({
      errorCode: ErrorCode.TICKET_TYPE_NOT_FOUND,
    });

    // 3b. Sales window closed -> 409 SALES_NOT_OPEN
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(
      baseContext({ salesStartAt: new Date('2026-12-13T00:00:00.000Z') }),
    );
    await expect(service.createCheckoutOrder(userId, dto)).rejects.toMatchObject({
      errorCode: ErrorCode.SALES_NOT_OPEN,
    });

    // 4. Insufficient available stock -> 409 OUT_OF_STOCK
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(
      baseContext({ available: 1 }),
    );
    await expect(service.createCheckoutOrder(userId, dto)).rejects.toMatchObject({
      errorCode: ErrorCode.OUT_OF_STOCK,
    });

    // 5. Unresolved payment -> 409 PAYMENT_STILL_PENDING with orderId details
    eventsService.lockAndReadCheckoutContext.mockResolvedValueOnce(baseContext());
    manager.query
      .mockResolvedValueOnce([]) // advisory lock
      .mockResolvedValueOnce([{ exists: true }]) // to_regclass('public.payments')
      .mockResolvedValueOnce([{ id: orderId }]); // blocking order

    try {
      await service.createCheckoutOrder(userId, dto);
      expect.unreachable('Expected PAYMENT_STILL_PENDING');
    } catch (error) {
      const appErr = error as AppException;
      expect(appErr.errorCode).toBe(ErrorCode.PAYMENT_STILL_PENDING);
      expect(appErr.details).toEqual({ orderId });
    }
  });

  it('reuses unexpired PENDING_PAYMENT order preserving original snapshot, quantity, and attendees', async () => {
    const createdAt = new Date('2026-12-12T11:55:00.000Z');
    const expiresAt = new Date('2026-12-12T12:10:00.000Z');
    manager.query
      .mockResolvedValueOnce([]) // advisory lock
      .mockResolvedValueOnce([{ exists: false }]) // to_regclass('public.payments')
      .mockResolvedValueOnce([
        {
          id: orderId,
          status: OrderStatus.PENDING_PAYMENT,
          currency: 'PKR',
          total_amount_paisa: 120000,
          expires_at: expiresAt,
          paid_at: null,
          created_at: createdAt,
          event_id: eventId,
          event_title: 'Developer Summit',
          event_start_time: new Date('2027-03-15T09:00:00.000Z'),
          event_end_time: new Date('2027-03-15T17:00:00.000Z'),
          event_venue: 'Auditorium A',
          event_status: EventStatus.PUBLISHED,
          ticket_type_id: ticketTypeId,
          ticket_type_name: 'General Admission',
          quantity: 1,
          unit_price_paisa: 120000,
          order_item_id: 'item-1',
        },
      ])
      .mockResolvedValueOnce([{ seq_no: 1, attendee_name: 'Original Guest' }]);

    // Current ticket price is 150000, request asks for qty=2 & different names -> returns reused qty=1 @ 120000
    const res = await service.createCheckoutOrder(userId, {
      eventId,
      ticketTypeId,
      quantity: 2,
      attendees: [{ name: 'Ali' }, { name: 'Sara' }],
    });

    expect(res.reused).toBe(true);
    expect(res.order.reused).toBe(true);
    expect(res.order.quantity).toBe(1);
    expect(res.order.unitPricePaisa).toBe(120000);
    expect(res.order.totalAmountPaisa).toBe(120000);
    expect(res.order.attendees).toEqual([{ seqNo: 1, name: 'Original Guest' }]);
  });

  it('cancels an unpaid PENDING_PAYMENT order to EXPIRED when zero payment rows exist', async () => {
    manager.query
      .mockResolvedValueOnce([{ event_id: eventId }])
      .mockResolvedValueOnce([{ exists: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: orderId, status: OrderStatus.PENDING_PAYMENT }])
      .mockResolvedValueOnce([[{ id: orderId }], 1])
      .mockResolvedValueOnce([
        {
          id: orderId,
          status: OrderStatus.EXPIRED,
          currency: 'PKR',
          total_amount_paisa: '120000',
          expires_at: new Date('2027-01-01T00:15:00.000Z'),
          paid_at: null,
          created_at: new Date('2027-01-01T00:00:00.000Z'),
          event_id: eventId,
          event_title: 'Test Conf',
          event_start_time: new Date('2027-02-01T10:00:00.000Z'),
          event_end_time: new Date('2027-02-01T18:00:00.000Z'),
          event_venue: 'Main Hall',
          event_status: EventStatus.PUBLISHED,
          ticket_type_id: ticketTypeId,
          ticket_type_name: 'General',
          order_item_id: 'item-1',
          quantity: 1,
          unit_price_paisa: '120000',
        },
      ])
      .mockResolvedValueOnce([{ seq_no: 1, attendee_name: 'Ada Lovelace' }]);

    const res = await service.cancelUnpaidPendingOrder(userId, orderId);

    expect(eventsService.lockEventStatusForShare).toHaveBeenCalledWith(
      eventId,
      manager,
    );
    expect(res.status).toBe(OrderStatus.EXPIRED);
    expect(res.payment).toBeNull();
    expect(res.attendees).toEqual([{ seqNo: 1, name: 'Ada Lovelace' }]);
  });

  it('rejects cancellation with 409 PAYMENT_STILL_PENDING when payment is INITIATED or PENDING', async () => {
    for (const paymentStatus of [PaymentStatus.INITIATED, PaymentStatus.PENDING]) {
      manager.query
        .mockResolvedValueOnce([{ event_id: eventId }])
        .mockResolvedValueOnce([{ exists: true }])
        .mockResolvedValueOnce([{ id: 'pay-1', status: paymentStatus }])
        .mockResolvedValueOnce([{ id: orderId, status: OrderStatus.PENDING_PAYMENT }]);

      let caught: AppException | undefined;
      try {
        await service.cancelUnpaidPendingOrder(userId, orderId);
      } catch (err) {
        caught = err as AppException;
      }

      expect(caught).toBeInstanceOf(AppException);
      expect(caught?.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(caught?.errorCode).toBe(ErrorCode.PAYMENT_STILL_PENDING);
    }
  });

  it('rejects cancellation with 409 INVALID_TRANSITION when order is already PAID', async () => {
    manager.query
      .mockResolvedValueOnce([{ event_id: eventId }])
      .mockResolvedValueOnce([{ exists: true }])
      .mockResolvedValueOnce([{ id: 'pay-1', status: PaymentStatus.SUCCESSFUL }])
      .mockResolvedValueOnce([{ id: orderId, status: OrderStatus.PAID }]);

    let caught: AppException | undefined;
    try {
      await service.cancelUnpaidPendingOrder(userId, orderId);
    } catch (err) {
      caught = err as AppException;
    }

    expect(caught).toBeInstanceOf(AppException);
    expect(caught?.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(caught?.errorCode).toBe(ErrorCode.INVALID_TRANSITION);
  });

  it('throws 404 ORDER_NOT_FOUND when cancelling a missing or unowned order', async () => {
    manager.query.mockResolvedValueOnce([]);

    let caught: AppException | undefined;
    try {
      await service.cancelUnpaidPendingOrder(userId, orderId);
    } catch (err) {
      caught = err as AppException;
    }

    expect(caught).toBeInstanceOf(AppException);
    expect(caught?.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(caught?.errorCode).toBe(ErrorCode.ORDER_NOT_FOUND);
  });
});
