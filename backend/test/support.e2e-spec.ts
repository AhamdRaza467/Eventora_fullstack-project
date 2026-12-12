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
import { OrderStatus } from '../src/orders/orders.enums.js';
import { ConversationStatus, MessageSenderRole } from '../src/support/support.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase9TestRecords(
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
      `DELETE FROM public.support_messages
        WHERE conversation_id IN (
          SELECT c.id
            FROM public.support_conversations c
            JOIN public.users u ON u.id = c.customer_id
           WHERE u.email LIKE $1
        )`,
      [`${emailPrefix}%`],
    );
    await ownerClient.query(
      `DELETE FROM public.support_conversations
        WHERE customer_id IN (SELECT id FROM public.users WHERE email LIKE $1)
           OR organization_id IN (SELECT id FROM public.organizations WHERE slug LIKE $2)`,
      [`${emailPrefix}%`, `${slugPrefix}%`],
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

describe('SupportModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp9-sup-';
  const slugPrefix = 'cp9-slug-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let usersService: UsersService;
  let jwtService: JwtService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase9TestRecords(ownerClient, emailPrefix, slugPrefix);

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
  });

  afterEach(async () => {
    await cleanPhase9TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase9TestRecords(ownerClient, emailPrefix, slugPrefix);
    await app.close();
    await ownerClient.end();
  });

  async function createAuthenticatedUser(
    suffix: string,
    opts?: { isSuperAdmin?: boolean },
  ) {
    const email = `${emailPrefix}${suffix}@example.com`;
    const user = await usersService.createPendingUser({
      name: `Support User ${suffix}`,
      email,
      passwordHash: '$2b$10$testplaceholderhashdonotlogin0000000000000000000000000000',
      rollNumber: null,
    });
    await usersService.activatePendingUser(user.id);
    if (opts?.isSuperAdmin) {
      await ownerClient.query(
        `UPDATE public.users SET is_super_admin = true WHERE id = $1`,
        [user.id],
      );
    }

    const accessToken = await jwtService.signAsync({
      sub: user.id,
      email: user.email,
      isSuperAdmin: Boolean(opts?.isSuperAdmin),
      type: 'access',
    });

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      accessToken,
    };
  }

  async function setupOrgEventAndOrder(
    adminToken: string,
    buyerToken: string,
    slugSuffix: string,
  ) {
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
        title: `Event ${slugSuffix}`,
        category: EventCategory.TECHNOLOGY,
        description: 'Support chat test event.',
        venue: 'Hall 1',
        startTime: new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
        capacity: 50,
      })
      .expect(201);
    const eventId = eventRes.body.data.id as string;

    const ttRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Pass', pricePaisa: 100000, quantity: 20 })
      .expect(201);
    const ticketTypeId = ttRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        eventId,
        ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Ticket Holder' }],
      })
      .expect(201);

    return {
      orgId,
      eventId,
      orderId: orderRes.body.data.id as string,
    };
  }

  it('enforces uniqueness, reuse, participant isolation (incl. Super Admin), status workflow, and reopen conflict', async () => {
    const adminA = await createAuthenticatedUser('adminA');
    const adminB = await createAuthenticatedUser('adminB');
    const customer = await createAuthenticatedUser('cust1');
    const scanner = await createAuthenticatedUser('scan1');
    const superAdmin = await createAuthenticatedUser('sadmin', {
      isSuperAdmin: true,
    });

    const orgA = await setupOrgEventAndOrder(
      adminA.accessToken,
      customer.accessToken,
      'org-a',
    );
    const orgB = await setupOrgEventAndOrder(
      adminB.accessToken,
      customer.accessToken,
      'org-b',
    );

    // Assign scanner on orgA event (must NOT grant access to support conversations)
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgA.orgId}/events/${orgA.eventId}/scanners`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ email: scanner.email })
      .expect(201);

    // Validation rejects whitespace or > 1000 char messages
    await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ organizationId: orgA.orgId, message: '   ' })
      .expect(400);

    // Order-linked conversation derives org from order; mismatched orgId returns 404 ORDER_NOT_FOUND
    await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        orderId: orgA.orderId,
        organizationId: orgB.orgId,
        message: 'Mismatch org test',
      })
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORDER_NOT_FOUND);
      });

    // 1. Start order-linked conversation (201, reused=false)
    const start1 = await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ orderId: orgA.orderId, message: 'First order message' })
      .expect(201);
    expect(start1.body.data.reused).toBe(false);
    expect(start1.body.data.conversation.status).toBe(ConversationStatus.OPEN);
    expect(start1.body.data.conversation.order).toEqual({
      id: orgA.orderId,
      status: OrderStatus.PENDING_PAYMENT,
    });
    const convOrder1Id = start1.body.data.conversation.id as string;

    // 2. Starting again while unresolved appends message (200, reused=true)
    const startAgain = await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ orderId: orgA.orderId, message: 'Second order message' })
      .expect(200);
    expect(startAgain.body.data.reused).toBe(true);
    expect(startAgain.body.data.conversation.id).toBe(convOrder1Id);

    // 3. No-order conversation is separate per (customer, org)
    const startNoOrder = await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ organizationId: orgA.orgId, message: 'General question' })
      .expect(201);
    expect(startNoOrder.body.data.reused).toBe(false);
    const convGeneralId = startNoOrder.body.data.conversation.id as string;
    expect(convGeneralId).not.toBe(convOrder1Id);

    // 4. Access isolation: orgB admin, assigned scanner, and Super Admin ALL get 404
    for (const outsiderToken of [
      adminB.accessToken,
      scanner.accessToken,
      superAdmin.accessToken,
    ]) {
      await request(app.getHttpServer())
        .get(`/api/v1/support/conversations/${convOrder1Id}`)
        .set('Authorization', `Bearer ${outsiderToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/v1/support/conversations/${convOrder1Id}/messages`)
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({ body: 'Unauthorized probe' })
        .expect(404);
    }

    // 5. Super Admin suspends orgA -> support chat still works cleanly (FR-SUPPORT-11)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${orgA.orgId}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);

    // Org inbox shows both conversations with unread=true and full order context (without email)
    const inboxRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${orgA.orgId}/support/conversations`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);
    expect(inboxRes.body.data).toHaveLength(2);
    const orderConvOrgView = inboxRes.body.data.find(
      (c: { id: string }) => c.id === convOrder1Id,
    );
    expect(orderConvOrgView.unread).toBe(true);
    expect(orderConvOrgView.customer.email).toBeUndefined();
    expect(orderConvOrgView.order.amountPaisa).toBe(100000);

    // Customer cannot change status (404 CONVERSATION_NOT_FOUND)
    await request(app.getHttpServer())
      .patch(`/api/v1/support/conversations/${convOrder1Id}/status`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ status: ConversationStatus.RESOLVED })
      .expect(404);

    // Admin transitions OPEN -> IN_PROGRESS -> RESOLVED; invalid OPEN -> IN_PROGRESS after RESOLVED is 409
    await request(app.getHttpServer())
      .patch(`/api/v1/support/conversations/${convOrder1Id}/status`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ status: ConversationStatus.IN_PROGRESS })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(ConversationStatus.IN_PROGRESS);
      });

    await request(app.getHttpServer())
      .patch(`/api/v1/support/conversations/${convOrder1Id}/status`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ status: ConversationStatus.RESOLVED })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(ConversationStatus.RESOLVED);
      });

    await request(app.getHttpServer())
      .patch(`/api/v1/support/conversations/${convOrder1Id}/status`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ status: ConversationStatus.IN_PROGRESS })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.INVALID_TRANSITION);
      });

    // Admin message on RESOLVED keeps status RESOLVED and identifies admin
    const adminReply = await request(app.getHttpServer())
      .post(`/api/v1/support/conversations/${convOrder1Id}/messages`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ body: 'Issue resolved, let us know if needed.' })
      .expect(201);
    expect(adminReply.body.data.conversationStatus).toBe(
      ConversationStatus.RESOLVED,
    );
    expect(adminReply.body.data.message.senderRole).toBe(
      MessageSenderRole.ORG_ADMIN,
    );
    expect(adminReply.body.data.message.sender.name).toBe(adminA.name);

    // Start a NEW unresolved conversation for the same order while convOrder1 is RESOLVED (allowed!)
    const startReplacement = await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ orderId: orgA.orderId, message: 'Opening new thread' })
      .expect(201);
    const activeConv2Id = startReplacement.body.data.conversation.id as string;
    expect(activeConv2Id).not.toBe(convOrder1Id);

    // Replying as customer on RESOLVED convOrder1 now collides with activeConv2 -> 409 CONVERSATION_ALREADY_ACTIVE
    await request(app.getHttpServer())
      .post(`/api/v1/support/conversations/${convOrder1Id}/messages`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ body: 'Try reopen resolved thread' })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.CONVERSATION_ALREADY_ACTIVE);
        expect(res.body.details.conversationId).toBe(activeConv2Id);
      });

    // Customer reply on resolved convGeneral reopens it cleanly to OPEN when no active duplicate exists
    await request(app.getHttpServer())
      .patch(`/api/v1/support/conversations/${convGeneralId}/status`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ status: ConversationStatus.RESOLVED })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/support/conversations/${convGeneralId}/messages`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ body: 'One more question please' })
      .expect(201)
      .expect((res) => {
        expect(res.body.data.conversationStatus).toBe(ConversationStatus.OPEN);
      });

    // eventora_app cannot DELETE from support tables
    await expect(
      dataSource.query(`DELETE FROM public.support_conversations WHERE id = $1`, [
        convOrder1Id,
      ]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });
  });

  it('supports keyset message cursors (after polling & before load-older) past many messages', async () => {
    const admin = await createAuthenticatedUser('adminPoll');
    const customer = await createAuthenticatedUser('custPoll');
    const org = await setupOrgEventAndOrder(
      admin.accessToken,
      customer.accessToken,
      'poll',
    );

    const startRes = await request(app.getHttpServer())
      .post('/api/v1/support/conversations')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ organizationId: org.orgId, message: 'Msg 1' })
      .expect(201);
    const convId = startRes.body.data.conversation.id as string;

    for (let i = 2; i <= 5; i += 1) {
      await request(app.getHttpServer())
        .post(`/api/v1/support/conversations/${convId}/messages`)
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ body: `Msg ${i}` })
        .expect(201);
    }

    // Initial load: newest 2 messages, returned oldest-first, hasMore = true
    const latestRes = await request(app.getHttpServer())
      .get(`/api/v1/support/conversations/${convId}/messages?limit=2`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(latestRes.body.data.map((m: { body: string }) => m.body)).toEqual([
      'Msg 4',
      'Msg 5',
    ]);
    expect(latestRes.body.meta).toEqual({ limit: 2, hasMore: true });

    const oldestOfLatestId = latestRes.body.data[0].id as string;
    const newestId = latestRes.body.data[1].id as string;

    // Load older via `before`
    const olderRes = await request(app.getHttpServer())
      .get(
        `/api/v1/support/conversations/${convId}/messages?limit=2&before=${oldestOfLatestId}`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(olderRes.body.data.map((m: { body: string }) => m.body)).toEqual([
      'Msg 2',
      'Msg 3',
    ]);
    expect(olderRes.body.meta).toEqual({ limit: 2, hasMore: true });

    // Send 2 more messages -> `after=newestId` returns strictly Msg 6 & Msg 7
    await request(app.getHttpServer())
      .post(`/api/v1/support/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ body: 'Msg 6' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/support/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ body: 'Msg 7' })
      .expect(201);

    const pollRes = await request(app.getHttpServer())
      .get(
        `/api/v1/support/conversations/${convId}/messages?limit=20&after=${newestId}`,
      )
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .expect(200);
    expect(pollRes.body.data.map((m: { body: string }) => m.body)).toEqual([
      'Msg 6',
      'Msg 7',
    ]);
    expect(pollRes.body.meta).toEqual({ limit: 20, hasMore: false });
  });
});
