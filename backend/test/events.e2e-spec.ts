import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { EventCategory, EventStatus, PublishFailureReason } from '../src/events/events.enums.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { NotificationType } from '../src/notifications/notifications.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase4TestRecords(
  ownerClient: pg.Client,
  emailPrefix: string,
  slugPrefix: string,
): Promise<void> {
  await ownerClient.query(
    `DELETE FROM public.notifications
      WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE $1)`,
    [`${emailPrefix}%`],
  );
  await ownerClient.query('BEGIN');
  try {
    await ownerClient.query(
      `ALTER TABLE public.ticket_types DISABLE TRIGGER trg_ticket_types_delete_guard`,
    );
    await ownerClient.query(
      `ALTER TABLE public.events DISABLE TRIGGER trg_events_delete_guard`,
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
  await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
}

describe('EventsModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp4-ev-';
  const slugPrefix = 'cp4-slug-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let usersService: UsersService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase4TestRecords(ownerClient, emailPrefix, slugPrefix);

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
    await cleanPhase4TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase4TestRecords(ownerClient, emailPrefix, slugPrefix);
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
      throw new Error(`Missing registered user ${email}`);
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

  async function createOrganization(
    accessToken: string,
    slugSuffix: string,
  ): Promise<{ id: string; slug: string }> {
    const slug = `${slugPrefix}${slugSuffix}`;
    const res = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: `Org ${slugSuffix}`,
        slug,
        description: 'Campus organizer',
      })
      .expect(201);

    return {
      id: res.body.data.id as string,
      slug: res.body.data.slug as string,
    };
  }

  it('enforces M05 database triggers, capacity guards, and eventora_app privileges', async () => {
    const admin = await createAuthenticatedUser('dbadmin');
    const org = await createOrganization(admin.accessToken, 'db-triggers');

    const eventRows = (await dataSource.query(
      `INSERT INTO public.events (
         organization_id, title, category, description, venue, start_time, end_time, capacity
       )
       VALUES ($1, 'Trigger Event', 'TECHNOLOGY', 'Desc', 'Hall A',
               now() + interval '10 days', now() + interval '11 days', 100)
       RETURNING id`,
      [org.id],
    )) as Array<{ id: string }>;
    const eventId = eventRows[0]!.id;

    // Cross-row capacity trigger blocks ticket quantity exceeding capacity
    await expect(
      dataSource.query(
        `INSERT INTO public.ticket_types (event_id, name, price_paisa, quantity)
         VALUES ($1, 'Too Big', 50000, 101)`,
        [eventId],
      ),
    ).rejects.toMatchObject({
      driverError: {
        code: '23514',
        constraint: 'ck_ticket_types_within_capacity',
      },
    });

    const ttRows = (await dataSource.query(
      `INSERT INTO public.ticket_types (event_id, name, price_paisa, quantity)
       VALUES ($1, 'Standard', 50000, 60)
       RETURNING id`,
      [eventId],
    )) as Array<{ id: string }>;
    const ttId = ttRows[0]!.id;

    // Lowering event capacity below ticket type total triggers ck_events_capacity_covers_ticket_types
    await expect(
      dataSource.query(
        `UPDATE public.events SET capacity = 50 WHERE id = $1`,
        [eventId],
      ),
    ).rejects.toMatchObject({
      driverError: {
        code: '23514',
        constraint: 'ck_events_capacity_covers_ticket_types',
      },
    });

    // Illegal status transition DRAFT -> CANCELLED raises EV409
    await expect(
      dataSource.query(
        `UPDATE public.events SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1`,
        [eventId],
      ),
    ).rejects.toMatchObject({
      driverError: { code: 'EV409' },
    });

    // Publish in DB then delete guard refuses deleting last ticket type and non-DRAFT event
    await dataSource.query(
      `UPDATE public.events SET status = 'PUBLISHED', published_at = now() WHERE id = $1`,
      [eventId],
    );
    await expect(
      dataSource.query(`DELETE FROM public.ticket_types WHERE id = $1`, [ttId]),
    ).rejects.toMatchObject({
      driverError: { code: 'EV409' },
    });
    await expect(
      dataSource.query(`DELETE FROM public.events WHERE id = $1`, [eventId]),
    ).rejects.toMatchObject({
      driverError: { code: 'EV409' },
    });

    // Grant DELETE on DRAFT event + ticket_types works for eventora_app after cleaning status
    const draftRows = (await dataSource.query(
      `INSERT INTO public.events (
         organization_id, title, category, description, venue, start_time, end_time, capacity
       )
       VALUES ($1, 'Removable Draft', 'SEMINAR', 'Desc', 'Room 1',
               now() + interval '5 days', now() + interval '6 days', 20)
       RETURNING id`,
      [org.id],
    )) as Array<{ id: string }>;
    const draftId = draftRows[0]!.id;
    const draftTtRows = (await dataSource.query(
      `INSERT INTO public.ticket_types (event_id, name, price_paisa, quantity)
       VALUES ($1, 'Pass', 10000, 10)
       RETURNING id`,
      [draftId],
    )) as Array<{ id: string }>;
    await dataSource.query(`DELETE FROM public.ticket_types WHERE id = $1`, [
      draftTtRows[0]!.id,
    ]);
    await dataSource.query(`DELETE FROM public.events WHERE id = $1`, [draftId]);
  });

  it('supports draft creation, publish validation, ticket type management, edits, notifications, and isolation', async () => {
    const owner = await createAuthenticatedUser('owner');
    const coAdmin = await createAuthenticatedUser('coadmin');
    const outsider = await createAuthenticatedUser('outsider');
    const org = await createOrganization(owner.accessToken, 'summit');

    // Add second admin to verify post-commit EVENT_UPDATED notification excludes editor
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/admins`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: coAdmin.email })
      .expect(201);

    const pastStart = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const futureStart = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString();
    const laterEnd = new Date(Date.now() + 11 * 24 * 3600 * 1000).toISOString();

    // Non-member cannot access or create event (404 ORGANIZATION_NOT_FOUND)
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({
        title: 'Blocked Event',
        category: EventCategory.TECHNOLOGY,
        description: 'Nope',
        venue: 'Hall',
        startTime: futureStart,
        endTime: laterEnd,
        capacity: 100,
      })
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORGANIZATION_NOT_FOUND);
      });

    // Create draft starting in the past initially
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'AI Engineering Conference',
        category: EventCategory.TECHNOLOGY,
        description: 'Deep dive into production systems.',
        venue: 'Main Auditorium',
        startTime: pastStart,
        endTime: futureEnd,
        capacity: 100,
        coverImageUrl: 'https://example.com/ai-conf.jpg',
      })
      .expect(201);

    const eventId = createRes.body.data.id as string;
    expect(createRes.body.data.status).toBe(EventStatus.DRAFT);

    // Publish fails with both NO_TICKET_TYPES and START_IN_PAST
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({})
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.PUBLISH_PRECONDITION_FAILED);
        expect(res.body.details.reasons).toEqual([
          PublishFailureReason.NO_TICKET_TYPES,
          PublishFailureReason.START_IN_PAST,
        ]);
      });

    // Add ticket types, check duplicate name & capacity guard
    const tt1Res = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Early Bird', pricePaisa: 120000, quantity: 60 })
      .expect(201);
    const tt1Id = tt1Res.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'early bird', pricePaisa: 150000, quantity: 20 })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.DUPLICATE_TICKET_TYPE);
      });

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'VIP', pricePaisa: 300000, quantity: 41 })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.CAPACITY_EXCEEDED);
      });

    // Cannot delete draft while it has ticket types
    await request(app.getHttpServer())
      .delete(`/api/v1/organizations/${org.id}/events/${eventId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.EVENT_HAS_TICKET_TYPES);
      });

    // Public routes must return 404 for DRAFT events
    await request(app.getHttpServer())
      .get(`/api/v1/events/${eventId}`)
      .expect(404)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.EVENT_NOT_FOUND);
      });

    // Update draft start/end times to future, add second ticket type, publish
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${org.id}/events/${eventId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ startTime: futureStart, endTime: laterEnd })
      .expect(200);

    const tt2Res = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'VIP', pricePaisa: 300000, quantity: 40 })
      .expect(201);
    const tt2Id = tt2Res.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(EventStatus.PUBLISHED);
        expect(res.body.data.publishedAt).toBeTruthy();
      });

    // Editing title on PUBLISHED fails with 409 FIELD_NOT_EDITABLE
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${org.id}/events/${eventId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Renamed', venue: 'New Hall' })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.FIELD_NOT_EDITABLE);
        expect(res.body.details.fields).toEqual(['title']);
      });

    // Editing venue on PUBLISHED succeeds and notifies co-admin (not editor)
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${org.id}/events/${eventId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ venue: 'Convention Center Hall B' })
      .expect(200);

    const coAdminNotifs = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${coAdmin.accessToken}`)
      .expect(200);
    expect(coAdminNotifs.body.data).toHaveLength(1);
    expect(coAdminNotifs.body.data[0].type).toBe(NotificationType.EVENT_UPDATED);

    const ownerNotifs = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(ownerNotifs.body.data).toHaveLength(0);

    // Delete first ticket type (leaves 1 on PUBLISHED), then deleting the last fails
    await request(app.getHttpServer())
      .delete(
        `/api/v1/organizations/${org.id}/events/${eventId}/ticket-types/${tt2Id}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete(
        `/api/v1/organizations/${org.id}/events/${eventId}/ticket-types/${tt1Id}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.LAST_TICKET_TYPE);
      });
  });

  it('supports public discovery, LIKE wildcard escaping, public org page events, admin eventsCount, and suspended cancel rules', async () => {
    const admin = await createAuthenticatedUser('pubadmin');
    const superAdmin = await createAuthenticatedUser('super', {
      isSuperAdmin: true,
    });
    const org = await createOrganization(admin.accessToken, 'public');

    const start1 = new Date(Date.now() + 4 * 24 * 3600 * 1000).toISOString();
    const end1 = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();

    const evRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        title: '100% Campus Hackathon',
        category: EventCategory.COMPETITION,
        description: 'Build in 24 hours.',
        venue: 'CS Block',
        startTime: start1,
        endTime: end1,
        capacity: 150,
      })
      .expect(201);
    const eventId = evRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'Team Pass', pricePaisa: 250000, quantity: 50 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(200);

    // Public discovery with escaped % matches "100%" and hides non-matching titles
    const matchRes = await request(app.getHttpServer())
      .get('/api/v1/events')
      .query({ q: '100%', category: EventCategory.COMPETITION })
      .expect(200);
    expect(matchRes.body.data.some((e: { id: string }) => e.id === eventId)).toBe(
      true,
    );
    const matched = matchRes.body.data.find(
      (e: { id: string }) => e.id === eventId,
    );
    expect(matched.fromPricePaisa).toBe(250000);
    expect(matched.organization.slug).toBe(org.slug);
    expect(matched.status).toBeUndefined();

    // Public event details omit sold & quantity
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/events/${eventId}`)
      .expect(200);
    expect(detailRes.body.data.ticketTypes).toHaveLength(1);
    expect(detailRes.body.data.ticketTypes[0]).toMatchObject({
      name: 'Team Pass',
      pricePaisa: 250000,
      currency: 'PKR',
      available: 50,
    });
    expect(detailRes.body.data.ticketTypes[0].sold).toBeUndefined();
    expect(detailRes.body.data.ticketTypes[0].quantity).toBeUndefined();

    // Public organization page returns published upcoming events
    const publicOrgRes = await request(app.getHttpServer())
      .get(`/api/v1/public/organizations/${org.slug}`)
      .expect(200);
    expect(publicOrgRes.body.data.events).toHaveLength(1);
    expect(publicOrgRes.body.data.events[0].id).toBe(eventId);

    // Super Admin organizations directory reflects real eventsCount
    const adminOrgsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/organizations')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);
    const orgRow = adminOrgsRes.body.data.find(
      (item: { id: string }) => item.id === org.id,
    );
    expect(orgRow.eventsCount).toBe(1);

    // Suspend organization -> editing/creating blocked (409 ORGANIZATION_SUSPENDED), cancel allowed
    await request(app.getHttpServer())
      .post(`/api/v1/admin/organizations/${org.id}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        title: 'Blocked Draft',
        category: EventCategory.SEMINAR,
        description: 'Blocked',
        venue: 'Hall',
        startTime: start1,
        endTime: end1,
        capacity: 50,
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.ORGANIZATION_SUSPENDED);
      });

    // Rejects unknown body properties like { reason: '...' } on cancel
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/cancel`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Not allowed' })
      .expect(400)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.VALIDATION_FAILED);
      });

    // Suspended org MAY cancel with empty body
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${org.id}/events/${eventId}/cancel`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe(EventStatus.CANCELLED);
        expect(res.body.data.cancelledAt).toBeTruthy();
      });

    // Cancelled event is hidden from public detail (404 EVENT_NOT_FOUND)
    await request(app.getHttpServer())
      .get(`/api/v1/events/${eventId}`)
      .expect(404);
  });
});
