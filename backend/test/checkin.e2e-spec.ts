import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { CheckinScanResult, ScannerAssignmentStatus } from '../src/checkin/checkin.enums.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { EventCategory } from '../src/events/events.enums.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { NotificationType } from '../src/notifications/notifications.enums.js';
import { TicketStatus } from '../src/tickets/tickets.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase7TestRecords(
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

describe('CheckinModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp7-scan-';
  const slugPrefix = 'cp7-slug-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let usersService: UsersService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase7TestRecords(ownerClient, emailPrefix, slugPrefix);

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
    await cleanPhase7TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase7TestRecords(ownerClient, emailPrefix, slugPrefix);
    await app.close();
    await ownerClient.end();
  });

  async function createAuthenticatedUser(
    suffix: string,
    opts?: { rollNumber?: string },
  ) {
    const email = `${emailPrefix}${suffix}@example.com`;
    const password = 'EventoraPass123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: `Scanner User ${suffix}`,
        email,
        password,
        ...(opts?.rollNumber ? { rollNumber: opts.rollNumber } : {}),
      })
      .expect(201);

    const user = await usersService.findByEmail(email);
    if (!user) {
      throw new Error(`Missing user ${email}`);
    }
    await usersService.activatePendingUser(user.id);
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return {
      id: user.id,
      email,
      name: user.name,
      accessToken: loginRes.body.data.accessToken as string,
    };
  }

  async function setupEvent(
    adminToken: string,
    slugSuffix: string,
    windowOffsetHours: { startOffsetHours: number; endOffsetHours: number },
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

    // Create published future event first, then shift window in DB for check-in testing
    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: `Event ${slugSuffix}`,
        category: EventCategory.TECHNOLOGY,
        description: 'Check-in integration test event.',
        venue: 'Main Auditorium',
        startTime: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 5 * 3600 * 1000).toISOString(),
        capacity: 100,
      })
      .expect(201);
    const eventId = eventRes.body.data.id as string;

    const ttRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'General Pass', pricePaisa: 120000, quantity: 10 })
      .expect(201);
    const ticketTypeId = ttRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await ownerClient.query(
      `UPDATE public.events
          SET start_time = now() + ($2 || ' hours')::interval,
              end_time = now() + ($3 || ' hours')::interval
        WHERE id = $1`,
      [
        eventId,
        String(windowOffsetHours.startOffsetHours),
        String(windowOffsetHours.endOffsetHours),
      ],
    );

    return { orgId, eventId, ticketTypeId };
  }

  async function purchaseTickets(
    buyerToken: string,
    eventId: string,
    ticketTypeId: string,
    attendees: string[],
  ) {
    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        eventId,
        ticketTypeId,
        quantity: attendees.length,
        attendees: attendees.map((name) => ({ name })),
      })
      .expect(201);
    const orderId = orderRes.body.data.id as string;

    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/pay`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({})
      .expect(200);

    const { merchantRef, amountPaisa, currency, sig } =
      payRes.body.data.redirect.fields;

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

    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);

    return detailRes.body.data.tickets as Array<{
      id: string;
      attendeeName: string;
      qrValue: string;
    }>;
  }

  it('supports scanner assignment lifecycle, re-assignment history, revocation, M08 constraints, and notifications', async () => {
    const admin = await createAuthenticatedUser('admin1');
    const scannerA = await createAuthenticatedUser('scannerA');
    const scannerB = await createAuthenticatedUser('scannerB');
    const stranger = await createAuthenticatedUser('stranger1');

    const event1 = await setupEvent(admin.accessToken, 'ev1', {
      startOffsetHours: 1,
      endOffsetHours: 4,
    });
    const event2 = await setupEvent(
      admin.accessToken,
      'ev2',
      { startOffsetHours: 1, endOffsetHours: 4 },
      event1.orgId,
    );

    // Non-member cannot access organization scanner management routes (404)
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(404);

    // Assign multiple scanners to event1 and multiple events to scannerA
    const assignARes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(201);
    const assignmentA1 = assignARes.body.data;
    expect(assignmentA1.status).toBe(ScannerAssignmentStatus.ACTIVE);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerB.email })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${event2.orgId}/events/${event2.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(201);

    // Duplicate ACTIVE assignment -> 409 ALREADY_ASSIGNED
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ALREADY_ASSIGNED);
      });

    // Unknown user -> 404 USER_NOT_FOUND
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: 'doesnotexist@example.com' })
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.USER_NOT_FOUND);
      });

    // Scanner sees both assigned events + received SCANNER_ASSIGNED notification
    const myEventsBefore = await request(app.getHttpServer())
      .get('/api/v1/scanner/events')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .expect(200);
    expect(myEventsBefore.body.data).toHaveLength(2);

    const notifRes = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .expect(200);
    expect(
      notifRes.body.data.some(
        (n: { type: string }) => n.type === NotificationType.SCANNER_ASSIGNED,
      ),
    ).toBe(true);

    // Revoke assignmentA1 -> 200; double revoke -> 409; foreign event revoke -> 404
    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${event2.orgId}/events/${event2.eventId}/scanners/${assignmentA1.id}/revoke`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ASSIGNMENT_NOT_FOUND);
      });

    const revokeRes = await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners/${assignmentA1.id}/revoke`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(200);
    expect(revokeRes.body.data.status).toBe(ScannerAssignmentStatus.REVOKED);
    expect(revokeRes.body.data.revokedAt).toBeTruthy();

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners/${assignmentA1.id}/revoke`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.INVALID_TRANSITION);
      });

    // Revoked assignment disappears from /scanner/events and /scanner/events/:eventId
    const myEventsAfterRevoke = await request(app.getHttpServer())
      .get('/api/v1/scanner/events')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .expect(200);
    expect(myEventsAfterRevoke.body.data).toHaveLength(1);
    expect(myEventsAfterRevoke.body.data[0].event.id).toBe(event2.eventId);

    // Assigned event2 returns details via GET /scanner/events/:eventId; revoked event1 & unassigned buyer return 404
    const assignedDetailRes = await request(app.getHttpServer())
      .get(`/api/v1/scanner/events/${event2.eventId}`)
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .expect(200);
    expect(assignedDetailRes.body.data.event.id).toBe(event2.eventId);

    await request(app.getHttpServer())
      .get(`/api/v1/scanner/events/${event1.eventId}`)
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ASSIGNMENT_NOT_FOUND);
      });

    await request(app.getHttpServer())
      .get(`/api/v1/scanner/events/${event2.eventId}`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(404);

    // M08 trigger prevents REVOKED -> ACTIVE update; eventora_app cannot DELETE
    await expect(
      ownerClient.query(
        `UPDATE public.scanner_assignments SET status = 'ACTIVE', revoked_at = NULL WHERE id = $1`,
        [assignmentA1.id],
      ),
    ).rejects.toMatchObject({ code: 'EV409' });

    await expect(
      dataSource.query(`DELETE FROM public.scanner_assignments WHERE id = $1`, [
        assignmentA1.id,
      ]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });

    // Re-assigning revoked user inserts a NEW ACTIVE row while keeping REVOKED row in history
    const reassignRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(201);
    expect(reassignRes.body.data.id).not.toBe(assignmentA1.id);

    const historyRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${event1.orgId}/events/${event1.eventId}/scanners`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    // scannerA (NEW ACTIVE), scannerB (ACTIVE), scannerA (REVOKED history) = 3 rows
    expect(historyRes.body.data).toHaveLength(3);
  });

  it('enforces atomic concurrent single check-in, HMAC/wrong-event/revoked/window/cancelled/suspended scan rules', async () => {
    const admin = await createAuthenticatedUser('admin2');
    const scannerA = await createAuthenticatedUser('scanA2');
    const scannerB = await createAuthenticatedUser('scanB2');
    const buyer = await createAuthenticatedUser('buyer2', {
      rollNumber: 'BSCS-2026-042',
    });

    // Event 1: currently inside [start - 2h, end] scan window
    const openEvent = await setupEvent(admin.accessToken, 'open', {
      startOffsetHours: 1,
      endOffsetHours: 4,
    });
    // Event 2: outside window (> 2h before start)
    const earlyEvent = await setupEvent(
      admin.accessToken,
      'early',
      { startOffsetHours: 4, endOffsetHours: 7 },
      openEvent.orgId,
    );

    const openTickets = await purchaseTickets(
      buyer.accessToken,
      openEvent.eventId,
      openEvent.ticketTypeId,
      ['Attendee One', 'Attendee Two'],
    );
    const earlyTickets = await purchaseTickets(
      buyer.accessToken,
      earlyEvent.eventId,
      earlyEvent.ticketTypeId,
      ['Early Attendee'],
    );

    const assignA = await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${openEvent.orgId}/events/${openEvent.eventId}/scanners`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(201);
    const assignB = await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${openEvent.orgId}/events/${openEvent.eventId}/scanners`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerB.email })
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${earlyEvent.orgId}/events/${earlyEvent.eventId}/scanners`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(201);

    // 1. Concurrent simultaneous scans of openTickets[0] -> 1 VALID + 1 ALREADY_USED
    const [scan1, scan2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/checkin/scan')
        .set('Authorization', `Bearer ${scannerA.accessToken}`)
        .send({ eventId: openEvent.eventId, qrValue: openTickets[0]!.qrValue }),
      request(app.getHttpServer())
        .post('/api/v1/checkin/scan')
        .set('Authorization', `Bearer ${scannerB.accessToken}`)
        .send({ eventId: openEvent.eventId, qrValue: openTickets[0]!.qrValue }),
    ]);
    expect(scan1.status).toBe(200);
    expect(scan2.status).toBe(200);

    const results = [scan1.body.data, scan2.body.data];
    const validRes = results.find((r) => r.result === CheckinScanResult.VALID);
    const dupRes = results.find(
      (r) => r.result === CheckinScanResult.ALREADY_USED,
    );
    expect(validRes).toBeDefined();
    expect(dupRes).toBeDefined();
    expect(validRes.ticket).toEqual({
      attendeeName: 'Attendee One',
      ticketTypeName: 'General Pass',
      purchaserRollNumber: 'BSCS-2026-042',
    });
    expect(dupRes.ticket).toBeUndefined();
    expect(dupRes.checkedInAt).toBe(validRes.checkedInAt);
    expect([scannerA.name, scannerB.name]).toContain(dupRes.scannerName);

    // 2. Tampered QR / malformed QR -> 200 INVALID; over-long QR -> 400 VALIDATION_FAILED
    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .send({
        eventId: openEvent.eventId,
        qrValue: `${openTickets[1]!.qrValue}tamper`,
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({ result: CheckinScanResult.INVALID });
      });

    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .send({
        eventId: openEvent.eventId,
        qrValue: 'x'.repeat(513),
      })
      .expect(400);

    // 3. Ticket from earlyEvent scanned at openEvent -> WRONG_EVENT (no PII)
    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .send({ eventId: openEvent.eventId, qrValue: earlyTickets[0]!.qrValue })
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({ result: CheckinScanResult.WRONG_EVENT });
      });

    // 4. Ticket scanned outside 2-hour window -> NOT_ELIGIBLE
    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .send({ eventId: earlyEvent.eventId, qrValue: earlyTickets[0]!.qrValue })
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({
          result: CheckinScanResult.NOT_ELIGIBLE,
        });
      });

    // 5. Revoked scanner immediately gets NOT_ASSIGNED; unassigned buyer gets NOT_ASSIGNED
    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${openEvent.orgId}/events/${openEvent.eventId}/scanners/${assignA.body.data.id}/revoke`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .send({ eventId: openEvent.eventId, qrValue: openTickets[1]!.qrValue })
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({
          result: CheckinScanResult.NOT_ASSIGNED,
        });
      });

    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({ eventId: openEvent.eventId, qrValue: openTickets[1]!.qrValue })
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({
          result: CheckinScanResult.NOT_ASSIGNED,
        });
      });

    // 6. Suspended org blocks scanner assign/revoke with 409 ORGANIZATION_SUSPENDED,
    //    preserves historical GET .../scanners reads, still allows existing active scannerB
    //    to check in openTickets[1], and cancelling event voids ISSUED tickets while keeping CHECKED_IN
    await ownerClient.query(
      `UPDATE public.organizations SET status = 'SUSPENDED' WHERE id = $1`,
      [openEvent.orgId],
    );

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${openEvent.orgId}/events/${openEvent.eventId}/scanners`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ email: scannerA.email })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORGANIZATION_SUSPENDED);
      });

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${openEvent.orgId}/events/${openEvent.eventId}/scanners/${assignB.body.data.id}/revoke`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORGANIZATION_SUSPENDED);
      });

    await request(app.getHttpServer())
      .get(
        `/api/v1/organizations/${openEvent.orgId}/events/${openEvent.eventId}/scanners`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerB.accessToken}`)
      .send({ eventId: openEvent.eventId, qrValue: openTickets[1]!.qrValue })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.result).toBe(CheckinScanResult.VALID);
        expect(res.body.data.ticket.attendeeName).toBe('Attendee Two');
      });

    // Assign scannerB to cancelled event -> scan after cancel returns NOT_ELIGIBLE;
    // earlyTickets[0] becomes VOIDED, while openTickets remain CHECKED_IN
    await ownerClient.query(
      `UPDATE public.events
          SET start_time = now() + interval '1 hour',
              end_time = now() + interval '4 hours'
        WHERE id = $1`,
      [earlyEvent.eventId],
    );
    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${earlyEvent.orgId}/events/${earlyEvent.eventId}/cancel`,
      )
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/checkin/scan')
      .set('Authorization', `Bearer ${scannerA.accessToken}`)
      .send({ eventId: earlyEvent.eventId, qrValue: earlyTickets[0]!.qrValue })
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({
          result: CheckinScanResult.NOT_ELIGIBLE,
        });
      });

    // Verify openTickets stayed CHECKED_IN
    const openRow = (await ownerClient.query(
      `SELECT status FROM public.tickets WHERE id = $1`,
      [openTickets[0]!.id],
    )) as { rows: Array<{ status: TicketStatus }> };
    expect(openRow.rows[0]?.status).toBe(TicketStatus.CHECKED_IN);
  });
});
