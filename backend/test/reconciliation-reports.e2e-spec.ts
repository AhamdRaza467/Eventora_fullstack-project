import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { EventCategory } from '../src/events/events.enums.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { OrderStatus, PaymentStatus, ReviewReason } from '../src/orders/orders.enums.js';
import { NormalizedProviderStatus } from '../src/payments/payments.enums.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import { MockPaymentProvider } from '../src/payments/providers/mock-payment.provider.js';
import { TicketStatus } from '../src/tickets/tickets.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase8TestRecords(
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
      `DELETE FROM public.scanner_assignments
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

describe('Phase 8 Reconciliation, Review & Reports PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp8-rep-';
  const slugPrefix = 'cp8-slug-';
  let app: INestApplication<App>;
  let ownerClient: pg.Client;
  let usersService: UsersService;
  let jwtService: JwtService;
  let mockProvider: MockPaymentProvider;
  let paymentsService: PaymentsService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase8TestRecords(ownerClient, emailPrefix, slugPrefix);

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

    usersService = app.get(UsersService);
    jwtService = app.get(JwtService);
    mockProvider = app.get(MockPaymentProvider);
    paymentsService = app.get(PaymentsService);
  });

  afterEach(async () => {
    mockProvider.clearSimulatedState();
    await cleanPhase8TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase8TestRecords(ownerClient, emailPrefix, slugPrefix);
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
      email: user.email,
      name: user.name,
      accessToken,
    };
  }

  async function setupOrgAndEvent(
    adminToken: string,
    slugSuffix: string,
    existingOrgId?: string,
  ) {
    let orgId = existingOrgId;
    if (!orgId) {
      const orgRes = await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: `Org ${slugSuffix}`, slug: `${slugPrefix}${slugSuffix}` })
        .expect(201);
      orgId = orgRes.body.data.id as string;
    }

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: `Event ${slugSuffix}`,
        category: EventCategory.TECHNOLOGY,
        description: 'Phase 8 reconciliation and reporting integration test.',
        venue: 'Grand Hall',
        startTime: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
        capacity: 100,
      })
      .expect(201);
    const eventId = eventRes.body.data.id as string;

    const ttRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Early Bird', pricePaisa: 250000, quantity: 30 })
      .expect(201);
    const ticketTypeId = ttRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    return { orgId, eventId, ticketTypeId };
  }

  it('enforces reconciliation 1m safety margin, 1m/5m cadence, 20-payment batch cap, continued REVIEW_REQUIRED reconciliation, and refund guards', async () => {
    const admin = await createAuthenticatedUser('admin1');
    const setup = await setupOrgAndEvent(admin.accessToken, 'recon');

    // Create 22 orders with payments (22 > batch cap 20) + 2 orders without payments
    const paidOrderIds: string[] = [];
    const merchantRefs: string[] = [];
    for (let i = 0; i < 22; i += 1) {
      const buyer = await createAuthenticatedUser(`b${i}`);
      const oRes = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${buyer.accessToken}`)
        .send({
          eventId: setup.eventId,
          ticketTypeId: setup.ticketTypeId,
          quantity: 1,
          attendees: [{ name: `Attendee ${i}` }],
        })
        .expect(201);
      const oid = oRes.body.data.id as string;
      paidOrderIds.push(oid);
      const pRes = await request(app.getHttpServer())
        .post(`/api/v1/orders/${oid}/pay`)
        .set('Authorization', `Bearer ${buyer.accessToken}`)
        .expect(200);
      merchantRefs.push(pRes.body.data.redirect.fields.merchantRef as string);
    }

    // Expire first 22 orders 10 minutes ago; leave last_checked_at NULL
    await ownerClient.query(
      `UPDATE public.orders
          SET expires_at = now() - interval '10 minutes',
              created_at = now() - interval '25 minutes'
        WHERE id = ANY($1::uuid[])`,
      [paidOrderIds],
    );

    // 2 no-payment orders: one 20s past expiry (<1m safety margin), one 2m past expiry (>1m)
    const noPayFreshUser = await createAuthenticatedUser('nopay-fresh');
    const noPayOldUser = await createAuthenticatedUser('nopay-old');
    const noPayFresh = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${noPayFreshUser.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Fresh Buyer' }],
      })
      .expect(201);
    const noPayOld = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${noPayOldUser.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Old Buyer' }],
      })
      .expect(201);

    await ownerClient.query(
      `UPDATE public.orders
          SET expires_at = now() - interval '20 seconds',
              created_at = now() - interval '15 minutes 20 seconds'
        WHERE id = $1`,
      [noPayFresh.body.data.id],
    );
    await ownerClient.query(
      `UPDATE public.orders
          SET expires_at = now() - interval '2 minutes',
              created_at = now() - interval '17 minutes'
        WHERE id = $1`,
      [noPayOld.body.data.id],
    );

    // Pass 1: should check at most 20 payments and close only noPayOld
    await paymentsService.runReconciliationPass();

    const checkedCountRes = (await ownerClient.query(
      `SELECT count(*)::int AS cnt FROM public.payments WHERE order_id = ANY($1::uuid[]) AND last_checked_at IS NOT NULL`,
      [paidOrderIds],
    )) as { rows: Array<{ cnt: number }> };
    expect(checkedCountRes.rows[0]?.cnt).toBe(20);

    const noPayStatuses = (await ownerClient.query(
      `SELECT id, status FROM public.orders WHERE id = ANY($1::uuid[])`,
      [[noPayFresh.body.data.id, noPayOld.body.data.id]],
    )) as { rows: Array<{ id: string; status: OrderStatus }> };
    expect(noPayStatuses.rows.find((r) => r.id === noPayFresh.body.data.id)?.status).toBe(
      OrderStatus.PENDING_PAYMENT,
    );
    expect(noPayStatuses.rows.find((r) => r.id === noPayOld.body.data.id)?.status).toBe(
      OrderStatus.EXPIRED,
    );

    // Pass 2 immediately: picks up remaining 2 (while 20 recent <1m ones are skipped)
    await paymentsService.runReconciliationPass();
    const allCheckedRes = (await ownerClient.query(
      `SELECT count(*)::int AS cnt FROM public.payments WHERE order_id = ANY($1::uuid[]) AND last_checked_at IS NOT NULL`,
      [paidOrderIds],
    )) as { rows: Array<{ cnt: number }> };
    expect(allCheckedRes.rows[0]?.cnt).toBe(22);

    // Move order 0 past 60m expiry so it escalates to REVIEW_REQUIRED (PENDING_TIMEOUT),
    // verify start-refund rejects while payment is still PENDING, then simulate 5m cadence & on-time success
    const targetOrderId = paidOrderIds[0]!;
    const targetRef = merchantRefs[0]!;
    await ownerClient.query(
      `UPDATE public.orders
          SET expires_at = now() - interval '70 minutes',
              created_at = now() - interval '85 minutes'
        WHERE id = $1`,
      [targetOrderId],
    );
    await ownerClient.query(
      `UPDATE public.payments
          SET last_checked_at = now() - interval '2 minutes'
        WHERE order_id = $1`,
      [targetOrderId],
    );

    // Within 5m cadence after 60m -> payment not re-queried yet, order moves to REVIEW_REQUIRED (PENDING_TIMEOUT)
    mockProvider.setSimulatedStatus(targetRef, {
      status: NormalizedProviderStatus.SUCCESSFUL,
      merchantReference: targetRef,
      providerReference: 'MOCK-ONTIME-RECON',
      amountPaisa: 250000,
      currency: 'PKR',
      providerPaidAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
    });
    await paymentsService.runReconciliationPass();

    const revCheck = (await ownerClient.query(
      `SELECT status, review_reason FROM public.orders WHERE id = $1`,
      [targetOrderId],
    )) as { rows: Array<{ status: OrderStatus; review_reason: ReviewReason }> };
    expect(revCheck.rows[0]?.status).toBe(OrderStatus.REVIEW_REQUIRED);
    expect(revCheck.rows[0]?.review_reason).toBe(ReviewReason.PENDING_TIMEOUT);

    // start-refund cannot start while payment is still INITIATED/PENDING (409 PAYMENT_NOT_SUCCESSFUL)
    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${setup.orgId}/orders/${targetOrderId}/start-refund`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PAYMENT_NOT_SUCCESSFUL);
      });

    // Advance last_checked_at > 5 minutes ago -> continued reconciliation picks up REVIEW_REQUIRED & finishes as PAID
    await ownerClient.query(
      `UPDATE public.payments
          SET last_checked_at = now() - interval '6 minutes'
        WHERE order_id = $1`,
      [targetOrderId],
    );
    await paymentsService.runReconciliationPass();

    const paidCheck = (await ownerClient.query(
      `SELECT o.status AS o_status, p.status AS p_status
         FROM public.orders o JOIN public.payments p ON p.order_id = o.id
        WHERE o.id = $1`,
      [targetOrderId],
    )) as { rows: Array<{ o_status: OrderStatus; p_status: PaymentStatus }> };
    expect(paidCheck.rows[0]).toEqual({
      o_status: OrderStatus.PAID,
      p_status: PaymentStatus.SUCCESSFUL,
    });
  });

  it('computes accurate event/organization statistics, buyers list without emails, and enforces cross-org 404 isolation', async () => {
    const adminA = await createAuthenticatedUser('adminA');
    const adminB = await createAuthenticatedUser('adminB');
    const buyer = await createAuthenticatedUser('buyerA');

    const ev1 = await setupOrgAndEvent(adminA.accessToken, 'rep-ev1');
    const ev2 = await setupOrgAndEvent(adminA.accessToken, 'rep-ev2', ev1.orgId);
    const orgB = await setupOrgAndEvent(adminB.accessToken, 'rep-orgb');

    // Buy 3 tickets for ev1 (750000 paisa) and check in 2 of them
    const o1 = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: ev1.eventId,
        ticketTypeId: ev1.ticketTypeId,
        quantity: 3,
        attendees: [
          { name: 'Zara Khan' },
          { name: 'Bilal Tariq' },
          { name: 'Amina Raza' },
        ],
      })
      .expect(201);
    const pay1 = await request(app.getHttpServer())
      .post(`/api/v1/orders/${o1.body.data.id}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: pay1.body.data.redirect.fields.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: 750000,
        currency: 'PKR',
        sig: pay1.body.data.redirect.fields.sig,
      })
      .expect(200);

    // Check in 2 out of 3 tickets -> attendanceRate = round(2/3 * 100, 2) = 66.67
    const tRows = (await ownerClient.query(
      `SELECT id FROM public.tickets WHERE event_id = $1 ORDER BY seq_no ASC`,
      [ev1.eventId],
    )) as { rows: Array<{ id: string }> };
    await ownerClient.query(
      `UPDATE public.tickets
          SET status = 'CHECKED_IN', checked_in_at = now(), checked_in_by = $2
        WHERE id = ANY($1::uuid[])`,
      [[tRows.rows[0]!.id, tRows.rows[1]!.id], adminA.id],
    );

    // Buy 2 tickets for ev2 (500000 paisa), then cancel ev2 -> sold stays 2, tickets become VOIDED (validTickets = 0)
    const o2 = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId: ev2.eventId,
        ticketTypeId: ev2.ticketTypeId,
        quantity: 2,
        attendees: [{ name: 'Cancelled Guest 1' }, { name: 'Cancelled Guest 2' }],
      })
      .expect(201);
    const pay2 = await request(app.getHttpServer())
      .post(`/api/v1/orders/${o2.body.data.id}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/payments/mock/callback')
      .send({
        merchantRef: pay2.body.data.redirect.fields.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: 500000,
        currency: 'PKR',
        sig: pay2.body.data.redirect.fields.sig,
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${ev1.orgId}/events/${ev2.eventId}/cancel`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);

    // 1. Buyers list for ev1: ordered alphabetically, no email/CNIC
    const buyersRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ev1.orgId}/events/${ev1.eventId}/buyers`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);
    expect(buyersRes.body.data.map((r: { attendeeName: string }) => r.attendeeName)).toEqual([
      'Amina Raza',
      'Bilal Tariq',
      'Zara Khan',
    ]);
    for (const row of buyersRes.body.data) {
      expect(row.purchaserName).toBe(buyer.name);
      expect(row.email).toBeUndefined();
      expect(row.purchaserEmail).toBeUndefined();
      expect([TicketStatus.ISSUED, TicketStatus.CHECKED_IN]).toContain(row.status);
    }

    // 2. Event stats: ev1 (66.67%) and ev2 (0% attendanceRate with 0 validTickets, sold=2 preserved)
    const ev1Stats = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ev1.orgId}/events/${ev1.eventId}/stats`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);
    expect(ev1Stats.body.data).toEqual({
      currency: 'PKR',
      revenuePaisa: 750000,
      ticketsSold: 3,
      checkedIn: 2,
      validTickets: 3,
      attendanceRate: 66.67,
      byTicketType: [
        {
          ticketTypeId: ev1.ticketTypeId,
          name: 'Early Bird',
          quantity: 30,
          sold: 3,
        },
      ],
    });

    const ev2Stats = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ev1.orgId}/events/${ev2.eventId}/stats`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);
    expect(ev2Stats.body.data.ticketsSold).toBe(2);
    expect(ev2Stats.body.data.validTickets).toBe(0);
    expect(ev2Stats.body.data.attendanceRate).toBe(0);

    // 3. Organization stats: aggregates across Org A's 2 events (never includes Org B)
    const orgAStats = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ev1.orgId}/stats`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);
    expect(orgAStats.body.data).toEqual({
      currency: 'PKR',
      eventsCount: 2,
      revenuePaisa: 1250000,
      ticketsSold: 5,
      checkedIn: 2,
      validTickets: 3,
      attendanceRate: 66.67,
    });

    // 4. Cross-organization 404 isolation
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ev1.orgId}/stats`)
      .set('Authorization', `Bearer ${adminB.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ev1.orgId}/events/${orgB.eventId}/buyers`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(404);
  });
});
