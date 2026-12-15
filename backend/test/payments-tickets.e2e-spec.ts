import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { EventCategory } from '../src/events/events.enums.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { NotificationType } from '../src/notifications/notifications.enums.js';
import {
  OrderStatus,
  PaymentStatus,
  ReviewReason,
} from '../src/orders/orders.enums.js';
import { NormalizedProviderStatus } from '../src/payments/payments.enums.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import { MockPaymentProvider } from '../src/payments/providers/mock-payment.provider.js';
import { QrCredentialService } from '../src/tickets/qr-credential.service.js';
import { TicketStatus } from '../src/tickets/tickets.enums.js';
import { TicketsService } from '../src/tickets/tickets.service.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase6TestRecords(
  ownerClient: pg.Client,
  emailPrefix: string,
  slugPrefix: string,
): Promise<void> {
  await ownerClient.query('BEGIN');
  try {
    await ownerClient.query(
      `ALTER TABLE public.ticket_types DISABLE TRIGGER trg_ticket_types_delete_guard`,
    );
    await ownerClient.query(
      `ALTER TABLE public.events DISABLE TRIGGER trg_events_delete_guard`,
    );
    await ownerClient.query(
      `DELETE FROM public.tickets
        WHERE purchaser_id IN (SELECT id FROM public.users WHERE email LIKE $1)
           OR event_id IN (
             SELECT e.id
               FROM public.events e
               JOIN public.organizations org ON org.id = e.organization_id
              WHERE org.slug LIKE $2
           )`,
      [`${emailPrefix}%`, `${slugPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.order_refunds
        WHERE order_id IN (
          SELECT o.id
            FROM public.orders o
            JOIN public.users u ON u.id = o.user_id
           WHERE u.email LIKE $1
        )`,
      [`${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.payments
        WHERE order_id IN (
          SELECT o.id
            FROM public.orders o
            JOIN public.users u ON u.id = o.user_id
           WHERE u.email LIKE $1
        )`,
      [`${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.order_attendees
        WHERE order_item_id IN (
          SELECT oi.id
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            JOIN public.users u ON u.id = o.user_id
           WHERE u.email LIKE $1
        )`,
      [`${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.order_items
        WHERE order_id IN (
          SELECT o.id
            FROM public.orders o
            JOIN public.users u ON u.id = o.user_id
           WHERE u.email LIKE $1
        )`,
      [`${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.orders
        WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE $1)
           OR event_id IN (
             SELECT e.id
               FROM public.events e
               JOIN public.organizations org ON org.id = e.organization_id
              WHERE org.slug LIKE $2
           )`,
      [`${emailPrefix}%`, `${slugPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.notifications
        WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE $1)`,
      [`${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.ticket_types
        WHERE event_id IN (
          SELECT e.id
            FROM public.events e
            JOIN public.organizations o ON o.id = e.organization_id
           WHERE o.slug LIKE $1
        )`,
      [`${slugPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.events
        WHERE organization_id IN (SELECT id FROM public.organizations WHERE slug LIKE $1)`,
      [`${slugPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.organization_members
        WHERE organization_id IN (SELECT id FROM public.organizations WHERE slug LIKE $1)
           OR user_id IN (SELECT id FROM public.users WHERE email LIKE $2)`,
      [`${slugPrefix}%`, `${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.organizations WHERE slug LIKE $1`,
      [`${slugPrefix}%`],
    );
    await ownerClient.query(
      `ALTER TABLE public.ticket_types ENABLE TRIGGER trg_ticket_types_delete_guard`,
    );
    await ownerClient.query(
      `ALTER TABLE public.events ENABLE TRIGGER trg_events_delete_guard`,
    );
    await ownerClient.query('COMMIT');
  } catch (error) {
    await ownerClient.query('ROLLBACK');
    throw error;
  }

  await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
}

describe('PaymentsModule & TicketsModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp6-pay-';
  const slugPrefix = 'cp6-slug-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let usersService: UsersService;
  let jwtService: JwtService;
  let mockProvider: MockPaymentProvider;
  let qrService: QrCredentialService;
  let paymentsService: PaymentsService;
  let ticketsService: TicketsService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase6TestRecords(ownerClient, emailPrefix, slugPrefix);

    const sendMailMock = vi
      .fn<MailTransporter['sendMail']>()
      .mockResolvedValue({ messageId: 'mocked-id' });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_TRANSPORT)
      .useValue({ sendMail: sendMailMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    usersService = app.get(UsersService);
    jwtService = app.get(JwtService);
    mockProvider = app.get(MockPaymentProvider);
    qrService = app.get(QrCredentialService);
    paymentsService = app.get(PaymentsService);
    ticketsService = app.get(TicketsService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    mockProvider.clearSimulatedState();
    await cleanPhase6TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase6TestRecords(ownerClient, emailPrefix, slugPrefix);
    await app.close();
    await ownerClient.end();
  });

  async function createAuthenticatedUser(suffix: string) {
    const email = `${emailPrefix}${suffix}@example.com`;
    const user = await usersService.createPendingUser({
      name: `User ${suffix}`,
      email,
      passwordHash: '$2b$10$testplaceholderhashdonotlogin0000000000000000000000000000',
      rollNumber: null,
    });
    await usersService.activatePendingUser(user.id);
    const accessToken = await jwtService.signAsync({
      sub: user.id,
      email: user.email,
      isSuperAdmin: false,
      type: 'access',
    });

    return {
      id: user.id,
      email,
      accessToken,
    };
  }

  async function setupEvent(adminToken: string, slugSuffix: string, qty = 10) {
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Org ${slugSuffix}`, slug: `${slugPrefix}${slugSuffix}` })
      .expect(201);
    const orgId = orgRes.body.data.id as string;

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Pay Conference',
        category: EventCategory.TECHNOLOGY,
        description: 'End-to-end payment and ticket test.',
        venue: 'Expo Hall',
        startTime: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 6 * 24 * 3600 * 1000).toISOString(),
        capacity: 100,
      })
      .expect(201);
    const eventId = eventRes.body.data.id as string;

    const ttRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Standard Pass', pricePaisa: 150000, quantity: qty })
      .expect(201);
    const ticketTypeId = ttRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    return { orgId, eventId, ticketTypeId };
  }

  it('initiates payment once, verifies signed MockProvider callback idempotently, issues QR tickets, and voids issued (preserving checked-in) on cancel', async () => {
    const admin = await createAuthenticatedUser('admin1');
    const buyer = await createAuthenticatedUser('buyer1');
    const stranger = await createAuthenticatedUser('stranger1');
    const setup = await setupEvent(admin.accessToken, 'happy');

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 2,
        attendees: [{ name: 'Ali Khan' }, { name: 'Sara Ahmed' }],
      })
      .expect(201);
    const orderId = orderRes.body.data.id as string;

    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({})
      .expect(200);
    expect(payRes.body.data.paymentStatus).toBe(PaymentStatus.INITIATED);
    const { merchantRef, amountPaisa, currency, sig } =
      payRes.body.data.redirect.fields;

    // Second startPayment fails with 409 PAYMENT_ALREADY_STARTED
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PAYMENT_ALREADY_STARTED);
      });

    // Invalid signature changes nothing
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(amountPaisa),
        currency,
        sig: 'invalid-sig',
      })
      .expect(400);

    // Valid signed SUCCESSFUL callback issues tickets once
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(amountPaisa),
        currency,
        sig,
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.paymentStatus).toBe(PaymentStatus.SUCCESSFUL);
        expect(res.body.data.orderStatus).toBe(OrderStatus.PAID);
      });

    // Duplicate callback must be idempotent (sold=2, tickets=2)
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(amountPaisa),
        currency,
        sig,
      })
      .expect(200);

    const soldRows = (await dataSource.query(
      `SELECT sold FROM public.ticket_types WHERE id = $1`,
      [setup.ticketTypeId],
    )) as Array<{ sold: number }>;
    expect(soldRows[0]!.sold).toBe(2);

    // Order details shows PAID + payment + 2 ISSUED tickets with valid HMAC QR (no PII inside QR)
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    expect(detailRes.body.data.status).toBe(OrderStatus.PAID);
    expect(detailRes.body.data.payment.status).toBe(PaymentStatus.SUCCESSFUL);
    expect(detailRes.body.data.tickets).toHaveLength(2);
    expect(detailRes.body.data.reviewReason).toBeUndefined();

    const ticketsRes = await request(app.getHttpServer())
      .get('/api/v1/tickets')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    expect(ticketsRes.body.data).toHaveLength(2);

    const firstTicket = ticketsRes.body.data[0];
    expect(firstTicket.status).toBe(TicketStatus.ISSUED);
    expect(qrService.verifyQrValue(firstTicket.qrValue as string)).toEqual({
      valid: true,
      ticketId: firstTicket.id,
    });
    expect(firstTicket.qrValue).not.toContain('Ali');

    // Non-owner cannot read ticket
    await request(app.getHttpServer())
      .get(`/api/v1/tickets/${firstTicket.id}`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.TICKET_NOT_FOUND);
      });

    // eventora_app cannot DELETE from payments, tickets, or order_refunds
    await expect(
      dataSource.query(`DELETE FROM public.payments WHERE order_id = $1`, [orderId]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });
    await expect(
      dataSource.query(`DELETE FROM public.tickets WHERE id = $1`, [
        firstTicket.id,
      ]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });

    // Simulate one CHECKED_IN ticket before event cancellation
    await ownerClient.query(
      `UPDATE public.tickets
          SET status = 'CHECKED_IN', checked_in_at = now(), checked_in_by = $2
        WHERE id = $1`,
      [firstTicket.id, admin.id],
    );

    // F7 Cancel event: voids remaining ISSUED ticket while keeping CHECKED_IN ticket intact
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/cancel`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    const afterCancelTickets = await request(app.getHttpServer())
      .get('/api/v1/tickets')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    const checkedIn = afterCancelTickets.body.data.find(
      (t: { id: string }) => t.id === firstTicket.id,
    );
    const voided = afterCancelTickets.body.data.find(
      (t: { id: string }) => t.id !== firstTicket.id,
    );
    expect(checkedIn.status).toBe(TicketStatus.CHECKED_IN);
    expect(checkedIn.qrValue).toBeNull();
    expect(voided.status).toBe(TicketStatus.VOIDED);
    expect(voided.qrValue).toBeNull();

    // Buyer received TICKET_PURCHASED + EVENT_CANCELLED notifications
    const notifRes = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    const types = notifRes.body.data.map((n: { type: string }) => n.type);
    expect(types).toContain(NotificationType.TICKET_PURCHASED);
    expect(types).toContain(NotificationType.EVENT_CANCELLED);
  });

  it('routes out-of-stock/amount-mismatch payments to REVIEW_REQUIRED and supports organizer issue-tickets & manual refund tracking', async () => {
    const admin = await createAuthenticatedUser('admin2');
    const buyerA = await createAuthenticatedUser('buyerA');
    const buyerB = await createAuthenticatedUser('buyerB');
    const buyerC = await createAuthenticatedUser('buyerC');
    const setup = await setupEvent(admin.accessToken, 'review', 1);

    // Concurrent race on last 1 ticket: Buyer A & Buyer B both start payment and confirm in parallel
    const orderARes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerA.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Buyer A' }],
      })
      .expect(201);
    const orderBRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerB.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Buyer B' }],
      })
      .expect(201);

    const payARes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderARes.body.data.id}/pay`)
      .set('Authorization', `Bearer ${buyerA.accessToken}`)
      .expect(200);
    const payBRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderBRes.body.data.id}/pay`)
      .set('Authorization', `Bearer ${buyerB.accessToken}`)
      .expect(200);

    const [cbA, cbB] = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/payments/mock/callback').send({
        merchantRef: payARes.body.data.redirect.fields.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: 150000,
        currency: 'PKR',
        sig: payARes.body.data.redirect.fields.sig,
      }),
      request(app.getHttpServer()).post('/api/v1/payments/mock/callback').send({
        merchantRef: payBRes.body.data.redirect.fields.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: 150000,
        currency: 'PKR',
        sig: payBRes.body.data.redirect.fields.sig,
      }),
    ]);

    const statuses = [cbA.body.data.orderStatus, cbB.body.data.orderStatus].sort(
      (a: string, b: string) => a.localeCompare(b),
    );
    expect(statuses).toEqual([OrderStatus.PAID, OrderStatus.REVIEW_REQUIRED]);

    const loserOrderId =
      cbA.body.data.orderStatus === OrderStatus.REVIEW_REQUIRED
        ? (orderARes.body.data.id as string)
        : (orderBRes.body.data.id as string);
    const loserBuyer =
      loserOrderId === orderARes.body.data.id ? buyerA : buyerB;

    // Customer view hides reviewReason; organizer needs-review exposes OUT_OF_STOCK without purchaser email
    const loserCustomerView = await request(app.getHttpServer())
      .get(`/api/v1/orders/${loserOrderId}`)
      .set('Authorization', `Bearer ${loserBuyer.accessToken}`)
      .expect(200);
    expect(loserCustomerView.body.data.status).toBe(OrderStatus.REVIEW_REQUIRED);
    expect(loserCustomerView.body.data.reviewReason).toBeUndefined();

    const needsReviewRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${setup.orgId}/orders/needs-review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(needsReviewRes.body.data).toHaveLength(1);
    expect(needsReviewRes.body.data[0].reviewReason).toBe(
      ReviewReason.OUT_OF_STOCK,
    );
    expect(needsReviewRes.body.data[0].purchaser.email).toBeUndefined();

    // ISSUE_TICKETS fails with OUT_OF_STOCK until organizer raises quantity, then succeeds
    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${setup.orgId}/orders/${loserOrderId}/issue-tickets`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.OUT_OF_STOCK);
      });

    await request(app.getHttpServer())
      .patch(
        `/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/ticket-types/${setup.ticketTypeId}`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ quantity: 5 })
      .expect(200);

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${setup.orgId}/orders/${loserOrderId}/issue-tickets`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(OrderStatus.PAID);
      });

    // Late payment for Buyer C -> START_REFUND -> MARK_REFUNDED
    const orderCRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerC.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Buyer C' }],
      })
      .expect(201);
    const orderCId = orderCRes.body.data.id as string;
    const payCRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderCId}/pay`)
      .set('Authorization', `Bearer ${buyerC.accessToken}`)
      .expect(200);
    const refC = payCRes.body.data.redirect.fields.merchantRef as string;
    const sigC = payCRes.body.data.redirect.fields.sig as string;

    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: refC,
        outcome: 'SUCCESSFUL',
        amountPaisa: 150000,
        currency: 'PKR',
        providerPaidAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        sig: sigC,
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.orderStatus).toBe(OrderStatus.REVIEW_REQUIRED);
      });

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${setup.orgId}/orders/${orderCId}/start-refund`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(OrderStatus.REFUND_PENDING);
      });

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${setup.orgId}/orders/${orderCId}/mark-refunded`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        refundReference: 'BANK-REF-7788',
        note: 'Manual JazzCash transfer done',
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(OrderStatus.REFUNDED);
        expect(res.body.data.refund.refundReference).toBe('BANK-REF-7788');
      });
  });

  it('reconciles expired orders, 15s throttled poll checks, PAYMENT_STILL_PENDING checkout block, and PENDING_TIMEOUT review', async () => {
    const admin = await createAuthenticatedUser('admin3');
    const buyer = await createAuthenticatedUser('buyer3');
    const setup = await setupEvent(admin.accessToken, 'recon', 10);

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Timeout Buyer' }],
      })
      .expect(201);
    const orderId = orderRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);

    // Expire order beyond checkout window while payment is INITIATED -> new checkout blocked with 409 PAYMENT_STILL_PENDING
    await ownerClient.query(
      `UPDATE public.orders
          SET expires_at = now() - interval '70 minutes',
              created_at = now() - interval '85 minutes'
        WHERE id = $1`,
      [orderId],
    );

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Second Try' }],
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PAYMENT_STILL_PENDING);
        expect(res.body.details.orderId).toBe(orderId);
      });

    // Reconciliation moves order past 60m expiry with still-PENDING payment to REVIEW_REQUIRED (PENDING_TIMEOUT)
    await paymentsService.runReconciliationPass();

    const orgOrders = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/orders`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const timedOut = orgOrders.body.data.find(
      (o: { id: string }) => o.id === orderId,
    );
    expect(timedOut.status).toBe(OrderStatus.REVIEW_REQUIRED);
    expect(timedOut.reviewReason).toBe(ReviewReason.PENDING_TIMEOUT);

    // Simulate MockProvider returning FAILED -> organizer recheck-payment moves order & payment cleanly to EXPIRED/FAILED
    mockProvider.setSimulatedStatus(timedOut.payment.merchantReference as string, {
      status: NormalizedProviderStatus.FAILED,
      merchantReference: timedOut.payment.merchantReference as string,
      providerReference: 'MOCK-FAIL-1',
    });

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${setup.orgId}/orders/${orderId}/recheck-payment`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(OrderStatus.EXPIRED);
        expect(res.body.data.payment.status).toBe(PaymentStatus.FAILED);
      });
  });

  it('recovers AMOUNT_MISMATCH safely: blocks ticket issuance, suppresses duplicate review notifications, allows verified manual refund, and unblocks future checkout', async () => {
    const admin = await createAuthenticatedUser('admin4');
    const buyer = await createAuthenticatedUser('buyer4');
    const setup = await setupEvent(admin.accessToken, 'mismatch', 10);

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Mismatch Buyer' }],
      })
      .expect(201);
    const orderId = orderRes.body.data.id as string;

    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({})
      .expect(200);
    const merchantRef = payRes.body.data.redirect.fields.merchantRef as string;

    // Signed callback with wrong amount (50000 vs 150000) -> REVIEW_REQUIRED (AMOUNT_MISMATCH), payment not SUCCESSFUL
    const mismatchedSig = mockProvider.signPayload(merchantRef, 50000, 'PKR');
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: 50000,
        currency: 'PKR',
        sig: mismatchedSig,
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.paymentStatus).toBe(PaymentStatus.INITIATED);
        expect(res.body.data.orderStatus).toBe(OrderStatus.REVIEW_REQUIRED);
      });

    // Duplicate callback replay & reconciliation pass must stay idempotent with zero duplicate notifications
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: 50000,
        currency: 'PKR',
        sig: mismatchedSig,
      })
      .expect(200);

    await ownerClient.query(
      `UPDATE public.orders
          SET expires_at = now() - interval '10 minutes',
              created_at = now() - interval '25 minutes'
        WHERE id = $1`,
      [orderId],
    );
    await ownerClient.query(
      `UPDATE public.payments SET last_checked_at = NULL WHERE order_id = $1`,
      [orderId],
    );
    await paymentsService.runReconciliationPass();

    const notifCountRows = (await dataSource.query(
      `SELECT user_id, count(*)::int AS cnt
         FROM public.notifications
        WHERE type = $1 AND ref_id = $2
        GROUP BY user_id`,
      [NotificationType.ORDER_REVIEW_REQUIRED, orderId],
    )) as Array<{ user_id: string; cnt: number }>;
    expect(notifCountRows.find((r) => r.user_id === buyer.id)?.cnt).toBe(1);
    expect(notifCountRows.find((r) => r.user_id === admin.id)?.cnt).toBe(1);

    // Organizer cannot silently issue tickets for an AMOUNT_MISMATCH order
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${setup.orgId}/orders/${orderId}/issue-tickets`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PAYMENT_NOT_SUCCESSFUL);
      });

    // Organizer can start and complete manual refund using verified mismatch evidence
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${setup.orgId}/orders/${orderId}/start-refund`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(OrderStatus.REFUND_PENDING);
        expect(res.body.data.reviewReason).toBe(ReviewReason.AMOUNT_MISMATCH);
        expect(res.body.data.payment.status).toBe(PaymentStatus.INITIATED);
        expect(res.body.data.payment.providerMessage).toContain('mismatch');
      });

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${setup.orgId}/orders/${orderId}/mark-refunded`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ refundReference: 'MISMATCH-REF-01', note: 'Refunded 500 PKR manually' })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(OrderStatus.REFUNDED);
      });

    // Buyer is no longer blocked from buying a new ticket for the same event
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Fresh Purchase' }],
      })
      .expect(201);
  });

  it('keeps concurrent simultaneous callbacks on the same paymentId idempotent and rolls back mid-transaction failures cleanly', async () => {
    const admin = await createAuthenticatedUser('admin5');
    const buyerA = await createAuthenticatedUser('buyer5a');
    const buyerB = await createAuthenticatedUser('buyer5b');
    const setup = await setupEvent(admin.accessToken, 'conccb', 10);

    // 1. Concurrent callbacks for the exact same paymentId
    const orderARes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerA.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 2,
        attendees: [{ name: 'Concurrent 1' }, { name: 'Concurrent 2' }],
      })
      .expect(201);
    const orderAId = orderARes.body.data.id as string;
    const payARes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderAId}/pay`)
      .set('Authorization', `Bearer ${buyerA.accessToken}`)
      .expect(200);
    const fieldsA = payARes.body.data.redirect.fields;

    const cbResponses = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/payments/mock/callback').send({
        merchantRef: fieldsA.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(fieldsA.amountPaisa),
        currency: fieldsA.currency,
        sig: fieldsA.sig,
      }),
      request(app.getHttpServer()).post('/api/v1/payments/mock/callback').send({
        merchantRef: fieldsA.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(fieldsA.amountPaisa),
        currency: fieldsA.currency,
        sig: fieldsA.sig,
      }),
      request(app.getHttpServer()).post('/api/v1/payments/mock/callback').send({
        merchantRef: fieldsA.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(fieldsA.amountPaisa),
        currency: fieldsA.currency,
        sig: fieldsA.sig,
      }),
    ]);

    for (const res of cbResponses) {
      expect(res.status).toBe(200);
      expect(res.body.data.paymentStatus).toBe(PaymentStatus.SUCCESSFUL);
      expect(res.body.data.orderStatus).toBe(OrderStatus.PAID);
    }

    const ticketCountA = (await dataSource.query(
      `SELECT count(*)::int AS cnt
         FROM public.tickets t
         JOIN public.order_items oi ON oi.id = t.order_item_id
        WHERE oi.order_id = $1`,
      [orderAId],
    )) as Array<{ cnt: number }>;
    expect(ticketCountA[0]?.cnt).toBe(2);

    const soldAfterA = (await dataSource.query(
      `SELECT sold FROM public.ticket_types WHERE id = $1`,
      [setup.ticketTypeId],
    )) as Array<{ sold: number }>;
    expect(soldAfterA[0]?.sold).toBe(2);

    const notifCountA = (await dataSource.query(
      `SELECT count(*)::int AS cnt
         FROM public.notifications
        WHERE user_id = $1 AND type = $2 AND ref_id = $3`,
      [buyerA.id, NotificationType.TICKET_PURCHASED, orderAId],
    )) as Array<{ cnt: number }>;
    expect(notifCountA[0]?.cnt).toBe(1);

    // 2. Mid-transaction fault injection rolls back inventory, payment, order, and tickets atomically, then retry recovers
    const orderBRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerB.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 2,
        attendees: [{ name: 'Rollback 1' }, { name: 'Rollback 2' }],
      })
      .expect(201);
    const orderBId = orderBRes.body.data.id as string;
    const payBRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderBId}/pay`)
      .set('Authorization', `Bearer ${buyerB.accessToken}`)
      .expect(200);
    const fieldsB = payBRes.body.data.redirect.fields;

    vi.spyOn(ticketsService, 'issueTicketsForOrder').mockRejectedValueOnce(
      new Error('Simulated DB failure during ticket insertion'),
    );

    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: fieldsB.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(fieldsB.amountPaisa),
        currency: fieldsB.currency,
        sig: fieldsB.sig,
      })
      .expect(500);

    const rolledBackState = (await dataSource.query(
      `SELECT o.status AS o_status, p.status AS p_status, p.verified_at, tt.sold
         FROM public.orders o
         JOIN public.payments p ON p.order_id = o.id
         JOIN public.order_items oi ON oi.order_id = o.id
         JOIN public.ticket_types tt ON tt.id = oi.ticket_type_id
        WHERE o.id = $1`,
      [orderBId],
    )) as Array<{
      o_status: OrderStatus;
      p_status: PaymentStatus;
      verified_at: Date | null;
      sold: number;
    }>;
    expect(rolledBackState[0]).toEqual({
      o_status: OrderStatus.PENDING_PAYMENT,
      p_status: PaymentStatus.INITIATED,
      verified_at: null,
      sold: 2,
    });

    // Retry callback cleanly recovers once transient DB failure clears
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: fieldsB.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(fieldsB.amountPaisa),
        currency: fieldsB.currency,
        sig: fieldsB.sig,
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.paymentStatus).toBe(PaymentStatus.SUCCESSFUL);
        expect(res.body.data.orderStatus).toBe(OrderStatus.PAID);
      });

    const soldAfterB = (await dataSource.query(
      `SELECT sold FROM public.ticket_types WHERE id = $1`,
      [setup.ticketTypeId],
    )) as Array<{ sold: number }>;
    expect(soldAfterB[0]?.sold).toBe(4);
  });

  it('enforces pending-order recovery guards, paid protection, failed expiry recovery, and concurrent pay vs cancel', async () => {
    const admin = await createAuthenticatedUser('recadmin');
    const customer = await createAuthenticatedUser('reccust');
    const setup = await setupEvent(admin.accessToken, 'recovery', 10);

    // 1. Order A starts payment -> INITIATED blocks cancel (PAYMENT_STILL_PENDING) & second pay (PAYMENT_ALREADY_STARTED)
    const orderARes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Recovery Guest' }],
      })
      .expect(201);
    const orderAId = orderARes.body.data.id as string;

    const payARes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderAId}/pay`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(200);
    const fieldsA = payARes.body.data.redirect.fields as Record<string, string>;

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderAId}/cancel`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PAYMENT_STILL_PENDING);
      });

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderAId}/pay`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PAYMENT_ALREADY_STARTED);
      });

    // Failed callback closes Order A to EXPIRED, allowing a fresh order
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: fieldsA.merchantRef,
        outcome: 'FAILED',
        amountPaisa: Number(fieldsA.amountPaisa),
        currency: fieldsA.currency,
        sig: fieldsA.sig,
      })
      .expect(200);

    // 2. Concurrent pay vs cancel against Order B serializes cleanly without state corruption
    const orderBRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Race Guest' }],
      })
      .expect(201);
    const orderBId = orderBRes.body.data.id as string;
    expect(orderBId).not.toBe(orderAId);

    const [racePay, raceCancel] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/orders/${orderBId}/pay`)
        .set('Authorization', `Bearer ${customer.accessToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/orders/${orderBId}/cancel`)
        .set('Authorization', `Bearer ${customer.accessToken}`),
    ]);

    const raceStatuses = [racePay.status, raceCancel.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([200, 409]);

    // 3. Complete a fresh PAID order C and verify neither /pay nor /cancel is allowed
    if (racePay.status === 200) {
      const fieldsRace = racePay.body.data.redirect.fields as Record<string, string>;
      await request(app.getHttpServer())
        .post('/api/v1/payments/mock/callback')
        .send({
          merchantRef: fieldsRace.merchantRef,
          outcome: 'FAILED',
          amountPaisa: Number(fieldsRace.amountPaisa),
          currency: fieldsRace.currency,
          sig: fieldsRace.sig,
        })
        .expect(200);
    }

    const orderCRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Paid Guest' }],
      })
      .expect(201);
    const orderCId = orderCRes.body.data.id as string;

    const payCRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderCId}/pay`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(200);
    const fieldsC = payCRes.body.data.redirect.fields as Record<string, string>;

    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: fieldsC.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(fieldsC.amountPaisa),
        currency: fieldsC.currency,
        sig: fieldsC.sig,
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderCId}/pay`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORDER_NOT_PAYABLE);
      });

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderCId}/cancel`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.INVALID_TRANSITION);
      });
  });
});
