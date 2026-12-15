import { type INestApplication } from '@nestjs/common';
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
import { OrderStatus } from '../src/orders/orders.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase5TestRecords(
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

describe('OrdersModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp5-ord-';
  const slugPrefix = 'cp5-slug-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let usersService: UsersService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase5TestRecords(ownerClient, emailPrefix, slugPrefix);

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
  });

  afterEach(async () => {
    await cleanPhase5TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase5TestRecords(ownerClient, emailPrefix, slugPrefix);
    await app.close();
    await ownerClient.end();
  });

  async function createAuthenticatedUser(
    suffix: string,
    opts?: { isSuperAdmin?: boolean },
  ): Promise<{ id: string; email: string; accessToken: string }> {
    const email = `${emailPrefix}${suffix}@example.com`;
    const password = 'EventoraPass123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: `User ${suffix}`, email, password })
      .expect(201);

    const user = await usersService.findByEmail(email);
    if (!user) {
      throw new Error(`Missing user ${email}`);
    }
    await usersService.activatePendingUser(user.id);
    if (opts?.isSuperAdmin) {
      await ownerClient.query(
        `UPDATE public.users SET is_super_admin = true WHERE id = $1`,
        [user.id],
      );
    }

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return {
      id: user.id,
      email,
      accessToken: loginRes.body.data.accessToken as string,
    };
  }

  async function createPublishedEventWithTiers(adminToken: string, slugSuffix: string) {
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Org ${slugSuffix}`, slug: `${slugPrefix}${slugSuffix}` })
      .expect(201);
    const orgId = orgRes.body.data.id as string;

    const startTime = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
    const endTime = new Date(Date.now() + 6 * 24 * 3600 * 1000).toISOString();

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Phase 5 Summit',
        category: EventCategory.TECHNOLOGY,
        description: 'Ticketing checkout summit.',
        venue: 'Main Hall',
        startTime,
        endTime,
        capacity: 200,
      })
      .expect(201);
    const eventId = eventRes.body.data.id as string;

    const tt1Res = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Standard', pricePaisa: 150000, quantity: 50 })
      .expect(201);
    const tt2Res = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'VIP', pricePaisa: 300000, quantity: 10 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    return {
      orgId,
      eventId,
      standardId: tt1Res.body.data.id as string,
      vipId: tt2Res.body.data.id as string,
    };
  }

  it('enforces M06 deferred attendee triggers, composite FKs, and eventora_app privileges', async () => {
    const admin = await createAuthenticatedUser('m06admin');
    const setup = await createPublishedEventWithTiers(admin.accessToken, 'm06');

    // Direct INSERT order + order_item WITHOUT order_attendees violates deferred ck_order_attendees_complete at COMMIT
    await expect(
      dataSource.transaction(async (manager) => {
        const orderRows = (await manager.query(
          `INSERT INTO public.orders (user_id, event_id, total_amount_paisa, expires_at)
           VALUES ($1, $2, 150000, now() + interval '15 minutes')
           RETURNING id`,
          [admin.id, setup.eventId],
        )) as Array<{ id: string }>;
        await manager.query(
          `INSERT INTO public.order_items (
             order_id, event_id, ticket_type_id, quantity, unit_price_paisa, line_total_paisa
           )
           VALUES ($1, $2, $3, 1, 150000, 150000)`,
          [orderRows[0]!.id, setup.eventId, setup.standardId],
        );
      }),
    ).rejects.toMatchObject({
      driverError: {
        code: '23514',
        constraint: 'ck_order_attendees_complete',
      },
    });

    // Successful transactional order creation via API; eventora_app cannot DELETE from orders tables
    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 1,
        attendees: [{ name: 'Ali Khan' }],
      })
      .expect(201);
    const createdOrderId = orderRes.body.data.id as string;

    await expect(
      dataSource.query(`DELETE FROM public.orders WHERE id = $1`, [createdOrderId]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });
    await expect(
      dataSource.query(`DELETE FROM public.order_items WHERE order_id = $1`, [
        createdOrderId,
      ]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });
    await expect(
      dataSource.query(`DELETE FROM public.order_attendees WHERE seq_no = 1`),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });

    // Deleting ticket type referenced by an order triggers FK 23503 -> 409 TICKET_TYPE_IN_USE
    await request(app.getHttpServer())
      .delete(
        `/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/ticket-types/${setup.standardId}`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.TICKET_TYPE_IN_USE);
      });
  });

  it('creates checkout order with price snapshot, preserves snapshot after price edit, reuses pending order, and blocks foreign access', async () => {
    const admin = await createAuthenticatedUser('orgadmin');
    const customer = await createAuthenticatedUser('customer');
    const otherUser = await createAuthenticatedUser('other');
    const setup = await createPublishedEventWithTiers(admin.accessToken, 'flow');

    // Reject client-supplied pricing/userId/cnic/attendee mismatch
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 2,
        attendees: [{ name: 'Ali Khan' }, { name: 'Sara Ahmed' }],
        totalAmountPaisa: 1,
      })
      .expect(400)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.VALIDATION_FAILED);
      });

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 2,
        attendees: [{ name: 'Ali Khan', cnic: '12345' }],
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 2,
        attendees: [{ name: 'Ali Khan' }],
      })
      .expect(400);

    // Valid checkout -> 201, reused=false, ~15 min expiry, sold NOT incremented
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 2,
        attendees: [{ name: '  Ali Khan  ' }, { name: 'Sara Ahmed' }],
      })
      .expect(201);

    const createdOrder = createRes.body.data;
    expect(createdOrder.status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(createdOrder.currency).toBe('PKR');
    expect(createdOrder.unitPricePaisa).toBe(150000);
    expect(createdOrder.totalAmountPaisa).toBe(300000);
    expect(createdOrder.reused).toBe(false);
    expect(createdOrder.attendees).toEqual([
      { seqNo: 1, name: 'Ali Khan' },
      { seqNo: 2, name: 'Sara Ahmed' },
    ]);
    expect(createdOrder.reviewReason).toBeUndefined();

    const expiryDeltaMs =
      new Date(createdOrder.expiresAt as string).getTime() -
      new Date(createdOrder.createdAt as string).getTime();
    expect(expiryDeltaMs).toBeGreaterThanOrEqual(14 * 60 * 1000);
    expect(expiryDeltaMs).toBeLessThanOrEqual(16 * 60 * 1000);

    // Verify checkout does NOT reserve/increment ticket_types.sold
    const ttRows = (await dataSource.query(
      `SELECT sold FROM public.ticket_types WHERE id = $1`,
      [setup.standardId],
    )) as Array<{ sold: number }>;
    expect(ttRows[0]!.sold).toBe(0);

    // Organizer increases ticket type price -> order retains snapshot 150000/300000
    await request(app.getHttpServer())
      .patch(
        `/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/ticket-types/${setup.standardId}`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ pricePaisa: 220000 })
      .expect(200);

    // Reuse existing PENDING_PAYMENT order for same ticket type -> 200 OK, reused=true, snapshot preserved!
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 3,
        attendees: [
          { name: 'Someone Else' },
          { name: 'Another' },
          { name: 'Third' },
        ],
      })
      .expect(200);

    expect(reuseRes.body.data.id).toBe(createdOrder.id);
    expect(reuseRes.body.data.reused).toBe(true);
    expect(reuseRes.body.data.quantity).toBe(2);
    expect(reuseRes.body.data.unitPricePaisa).toBe(150000);
    expect(reuseRes.body.data.totalAmountPaisa).toBe(300000);
    expect(reuseRes.body.data.attendees).toEqual([
      { seqNo: 1, name: 'Ali Khan' },
      { seqNo: 2, name: 'Sara Ahmed' },
    ]);

    // Different ticket type for same event creates a new order (201)
    const vipOrderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.vipId,
        quantity: 1,
        attendees: [{ name: 'VIP Guest' }],
      })
      .expect(201);
    expect(vipOrderRes.body.data.reused).toBe(false);
    expect(vipOrderRes.body.data.id).not.toBe(createdOrder.id);

    // Expired PENDING_PAYMENT order is NOT reused -> creates fresh 201 at updated price 220000
    await ownerClient.query(
      `UPDATE public.orders SET expires_at = created_at + interval '1 millisecond' WHERE id = $1`,
      [createdOrder.id],
    );
    const freshAfterExpiryRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 1,
        attendees: [{ name: 'Fresh Guest' }],
      })
      .expect(201);
    expect(freshAfterExpiryRes.body.data.id).not.toBe(createdOrder.id);
    expect(freshAfterExpiryRes.body.data.unitPricePaisa).toBe(220000);

    // My Orders list + filter & Order Detail ownership isolation
    await request(app.getHttpServer())
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .query({ userId: otherUser.id })
      .expect(400);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .query({ status: OrderStatus.PENDING_PAYMENT })
      .expect(200);
    expect(listRes.body.data).toHaveLength(3);
    expect(listRes.body.data[0].paymentStatus).toBeNull();
    expect(listRes.body.data[0].attendees).toBeUndefined();

    await request(app.getHttpServer())
      .get(`/api/v1/orders/${createdOrder.id}`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.unitPricePaisa).toBe(150000);
        expect(res.body.data.payment).toBeNull();
        expect(res.body.data.tickets).toEqual([]);
      });

    // Foreign user gets 404 ORDER_NOT_FOUND
    await request(app.getHttpServer())
      .get(`/api/v1/orders/${createdOrder.id}`)
      .set('Authorization', `Bearer ${otherUser.accessToken}`)
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORDER_NOT_FOUND);
      });
  });

  it('serializes concurrent double-click checkouts and enforces event/org/sales/stock restrictions', async () => {
    const admin = await createAuthenticatedUser('concadmin');
    const superAdmin = await createAuthenticatedUser('concsa', {
      isSuperAdmin: true,
    });
    const customer = await createAuthenticatedUser('conccust');
    const setup = await createPublishedEventWithTiers(admin.accessToken, 'conc');

    // Concurrent double-click: two identical checkouts for (customer, event, ticketType)
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({
          eventId: setup.eventId,
          ticketTypeId: setup.standardId,
          quantity: 2,
          attendees: [{ name: 'Race One' }, { name: 'Race Two' }],
        }),
      request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({
          eventId: setup.eventId,
          ticketTypeId: setup.standardId,
          quantity: 2,
          attendees: [{ name: 'Race One' }, { name: 'Race Two' }],
        }),
    ]);

    expect([resA.status, resB.status].sort((a, b) => a - b)).toEqual([200, 201]);
    expect(resA.body.data.id).toBe(resB.body.data.id);

    const dbCountRows = (await dataSource.query(
      `SELECT count(*)::int AS cnt FROM public.orders WHERE user_id = $1 AND event_id = $2`,
      [customer.id, setup.eventId],
    )) as Array<{ cnt: number }>;
    expect(dbCountRows[0]!.cnt).toBe(1);

    // Out of stock (> quantity 10 vs vip quantity 10, say set vip to 5 and ask for 6)
    await request(app.getHttpServer())
      .patch(
        `/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/ticket-types/${setup.vipId}`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ quantity: 5 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.vipId,
        quantity: 6,
        attendees: [
          { name: 'G1' },
          { name: 'G2' },
          { name: 'G3' },
          { name: 'G4' },
          { name: 'G5' },
          { name: 'G6' },
        ],
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.OUT_OF_STOCK);
      });

    // Suspended org blocks checkout (409 ORGANIZATION_SUSPENDED)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${setup.orgId}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 1,
        attendees: [{ name: 'Blocked User' }],
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORGANIZATION_SUSPENDED);
      });

    // Cancelled event takes priority over suspended org -> 409 EVENT_NOT_AVAILABLE
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${setup.orgId}/events/${setup.eventId}/cancel`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 1,
        attendees: [{ name: 'Cancelled Check' }],
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.EVENT_NOT_AVAILABLE);
      });
  });

  it('allows customer to cancel an unpaid PENDING_PAYMENT order while preserving history and releasing reuse', async () => {
    const admin = await createAuthenticatedUser('canceladmin');
    const customer = await createAuthenticatedUser('cancelcust');
    const otherUser = await createAuthenticatedUser('cancelother');
    const setup = await createPublishedEventWithTiers(admin.accessToken, 'cancel');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.standardId,
        quantity: 2,
        attendees: [{ name: 'First Attendee' }, { name: 'Second Attendee' }],
      })
      .expect(201);

    const firstOrderId = createRes.body.data.id as string;

    // Non-owner cannot cancel
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${firstOrderId}/cancel`)
      .set('Authorization', `Bearer ${otherUser.accessToken}`)
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORDER_NOT_FOUND);
      });

    // Owner cancels unpaid PENDING_PAYMENT order -> 200 EXPIRED
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${firstOrderId}/cancel`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.id).toBe(firstOrderId);
        expect(res.body.data.status).toBe(OrderStatus.EXPIRED);
        expect(res.body.data.payment).toBeNull();
        expect(res.body.data.attendees).toEqual([
          { seqNo: 1, name: 'First Attendee' },
          { seqNo: 2, name: 'Second Attendee' },
        ]);
      });

    // Order history row, order_items, and order_attendees remain preserved in DB
    const dbRows = (await dataSource.query(
      `SELECT o.status, COUNT(*)::int AS attendee_count
         FROM public.orders o
         JOIN public.order_items oi ON oi.order_id = o.id
         JOIN public.order_attendees oa ON oa.order_item_id = oi.id
        WHERE o.id = $1
        GROUP BY o.status`,
      [firstOrderId],
    )) as Array<{ status: OrderStatus; attendee_count: number }>;
    expect(dbRows[0]).toEqual({
      status: OrderStatus.EXPIRED,
      attendee_count: 2,
    });

    // Re-cancelling EXPIRED order returns 409 INVALID_TRANSITION
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${firstOrderId}/cancel`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.INVALID_TRANSITION);
      });

    // Pending-order reuse is now released -> new POST /orders creates a fresh order
    const replacementRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        eventId: setup.eventId,
        ticketTypeId: setup.vipId,
        quantity: 1,
        attendees: [{ name: 'Fresh Order Attendee' }],
      })
      .expect(201);

    expect(replacementRes.body.data.reused).toBe(false);
    expect(replacementRes.body.data.id).not.toBe(firstOrderId);
  });
});
