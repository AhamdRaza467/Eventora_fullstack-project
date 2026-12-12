import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import {
  NotificationRefType,
  NotificationType,
} from '../src/notifications/notifications.enums.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { OrganizationRole, OrganizationStatus } from '../src/organizations/organizations.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanPhase3TestRecords(
  ownerClient: pg.Client,
  emailPrefix: string,
  slugPrefix: string,
): Promise<void> {
  await ownerClient.query(
    `DELETE FROM public.notifications
      WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE $1)`,
    [`${emailPrefix}%`],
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
  await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
}

describe('OrganizationsModule & NotificationsModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp3-orgnot-';
  const slugPrefix = 'cp3-slug-';
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let notificationsService: NotificationsService;
  let usersService: UsersService;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await cleanPhase3TestRecords(ownerClient, emailPrefix, slugPrefix);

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
    notificationsService = app.get(NotificationsService);
    usersService = app.get(UsersService);
  });

  afterEach(async () => {
    await cleanPhase3TestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanPhase3TestRecords(ownerClient, emailPrefix, slugPrefix);
    await app.close();
    await ownerClient.end();
  });

  async function createAuthenticatedUser(
    suffix: string,
    name: string,
    activate = true,
  ): Promise<{ id: string; email: string; accessToken: string }> {
    const email = `${emailPrefix}${suffix}@example.com`;
    const password = 'correct horse battery';

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name, email, password })
      .expect(201);

    const user = await usersService.findByEmail(email);
    if (!user) {
      throw new Error(`Missing registered user ${email}`);
    }
    if (!activate) {
      return { id: user.id, email, accessToken: '' };
    }

    await usersService.activatePendingUser(user.id);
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

  it('enforces M03-M04 least-privilege eventora_app permissions and status triggers', async () => {
    const owner = await createAuthenticatedUser('priv', 'Priv Owner');
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Priv Test Org', slug: `${slugPrefix}priv` })
      .expect(201);
    const orgId = orgRes.body.data.id as string;

    // eventora_app cannot DELETE from organizations, organization_members, or notifications
    await expect(
      dataSource.query('DELETE FROM public.organizations WHERE id = $1', [orgId]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });
    await expect(
      dataSource.query(
        'DELETE FROM public.organization_members WHERE organization_id = $1',
        [orgId],
      ),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });
    await expect(
      dataSource.query('DELETE FROM public.notifications WHERE user_id = $1', [
        owner.id,
      ]),
    ).rejects.toMatchObject({ driverError: { code: '42501' } });

    // Status guard trigger enforces valid transitions (EV409)
    await dataSource.query(
      "UPDATE public.organizations SET status = 'SUSPENDED' WHERE id = $1",
      [orgId],
    );
    await expect(
      dataSource.query(
        "UPDATE public.organizations SET status = 'UNKNOWN' WHERE id = $1",
        [orgId],
      ),
    ).rejects.toMatchObject({ driverError: { code: 'EV409' } });

    // Check constraint enforces slug format on direct insert (23514)
    await expect(
      dataSource.query(
        "INSERT INTO public.organizations (name, slug) VALUES ('Bad', 'BAD SLUG')",
      ),
    ).rejects.toMatchObject({
      driverError: { code: '23514', constraint: 'ck_organizations_slug' },
    });
  });

  it('supports organization lifecycle, membership isolation (404), idempotent add-admin, and public profile', async () => {
    const server = app.getHttpServer();
    const admin1 = await createAuthenticatedUser('admin1', 'Admin One');
    const admin2 = await createAuthenticatedUser('admin2', 'Admin Two');
    const outsider = await createAuthenticatedUser('outsider', 'Outsider');
    const pending = await createAuthenticatedUser('pending', 'Pending User', false);

    // Invalid slug rejected with 400 VALIDATION_FAILED
    const badSlug = await request(server)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ name: 'Bad Slug Org', slug: 'Invalid Slug!' })
      .expect(400);
    expect(badSlug.body.error).toBe(ErrorCode.VALIDATION_FAILED);

    // Create organization -> 201 with ORG_ADMIN membership
    const slug = `${slugPrefix}cs-soc`;
    const created = await request(server)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({
        name: '  Computer Science Society  ',
        slug,
        description: 'Student-led technology events.',
      })
      .expect(201);

    expect(created.body.data).toMatchObject({
      name: 'Computer Science Society',
      slug,
      description: 'Student-led technology events.',
      status: OrganizationStatus.ACTIVE,
      role: OrganizationRole.ORG_ADMIN,
    });
    const orgId = created.body.data.id as string;

    // Duplicate slug -> 409 SLUG_TAKEN
    const dupSlug = await request(server)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({ name: 'Another Org', slug })
      .expect(409);
    expect(dupSlug.body.error).toBe(ErrorCode.SLUG_TAKEN);

    // GET /organizations/me scoped to caller
    const myOrgs1 = await request(server)
      .get('/api/v1/organizations/me')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .expect(200);
    expect(myOrgs1.body.data).toHaveLength(1);
    expect(myOrgs1.body.meta).toEqual({ page: 1, limit: 20, total: 1 });

    const myOrgsOutsider = await request(server)
      .get('/api/v1/organizations/me')
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .expect(200);
    expect(myOrgsOutsider.body.data).toEqual([]);

    // Non-member receives 404 ORGANIZATION_NOT_FOUND (never 403), malformed UUID -> 400
    await request(server)
      .get('/api/v1/organizations/not-a-uuid')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .expect(400);
    const nonMemberDetail = await request(server)
      .get(`/api/v1/organizations/${orgId}`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .expect(404);
    expect(nonMemberDetail.body.error).toBe(ErrorCode.ORGANIZATION_NOT_FOUND);

    // Add admin: non-existent or PENDING_VERIFICATION -> 404 USER_NOT_FOUND
    const unknownAdd = await request(server)
      .post(`/api/v1/organizations/${orgId}/admins`)
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ email: `${emailPrefix}missing@example.com` })
      .expect(404);
    expect(unknownAdd.body.error).toBe(ErrorCode.USER_NOT_FOUND);

    const pendingAdd = await request(server)
      .post(`/api/v1/organizations/${orgId}/admins`)
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ email: pending.email })
      .expect(404);
    expect(pendingAdd.body.error).toBe(ErrorCode.USER_NOT_FOUND);

    // Non-member cannot add admin -> 404 ORGANIZATION_NOT_FOUND
    await request(server)
      .post(`/api/v1/organizations/${orgId}/admins`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({ email: admin2.email })
      .expect(404);

    // Suspend org -> add-admin still works per 04-api §6.5
    await dataSource.query(
      "UPDATE public.organizations SET status = 'SUSPENDED' WHERE id = $1",
      [orgId],
    );

    const firstAdd = await request(server)
      .post(`/api/v1/organizations/${orgId}/admins`)
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ email: admin2.email })
      .expect(201);
    expect(firstAdd.body.data).toMatchObject({
      user: { id: admin2.id, name: 'Admin Two', email: admin2.email },
      role: OrganizationRole.ORG_ADMIN,
    });

    // Re-adding existing admin returns 200 idempotently
    await request(server)
      .post(`/api/v1/organizations/${orgId}/admins`)
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ email: admin2.email })
      .expect(200);

    // Members list ordered oldest first
    const membersRes = await request(server)
      .get(`/api/v1/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .expect(200);
    expect(membersRes.body.data.map((m: { user: { id: string } }) => m.user.id)).toEqual([
      admin1.id,
      admin2.id,
    ]);

    // Suspended org remains readable by members & on public page without private fields
    const memberSuspended = await request(server)
      .get(`/api/v1/organizations/${orgId}`)
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .expect(200);
    expect(memberSuspended.body.data.status).toBe(OrganizationStatus.SUSPENDED);

    const publicRes = await request(server)
      .get(`/api/v1/public/organizations/${slug}`)
      .expect(200);
    expect(publicRes.body).toEqual({
      data: {
        organization: {
          id: orgId,
          name: 'Computer Science Society',
          slug,
          description: 'Student-led technology events.',
        },
        events: [],
      },
      meta: { page: 1, limit: 20, total: 0 },
    });

    await request(server)
      .get('/api/v1/public/organizations/nonexistent-org-slug')
      .expect(404);
  });

  it('lists notifications, tracks unread count, enforces ownership, and marks read idempotently', async () => {
    const server = app.getHttpServer();
    const userA = await createAuthenticatedUser('notif-a', 'User A');
    const userB = await createAuthenticatedUser('notif-b', 'User B');

    const orgRes = await request(server)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Notif Org', slug: `${slugPrefix}notif` })
      .expect(201);
    const orgId = orgRes.body.data.id as string;

    // Seed notifications via NotificationsService
    await notificationsService.notifyUsers([userA.id], {
      type: NotificationType.TICKET_PURCHASED,
      title: 'Your tickets are ready',
      body: 'Your tickets for Developer Summit have been issued.',
      refType: NotificationRefType.ORDER,
      refId: '550e8400-e29b-41d4-a716-446655440010',
    });
    await notificationsService.notifyOrgAdmins(orgId, {
      type: NotificationType.ORDER_REVIEW_REQUIRED,
      title: 'Order needs review',
      body: 'An order requires manual review.',
      refType: NotificationRefType.ORDER,
      refId: '550e8400-e29b-41d4-a716-446655440011',
    });
    await notificationsService.notifyUsers([userB.id], {
      type: NotificationType.SCANNER_ASSIGNED,
      title: 'Scanner assigned',
      body: 'You were assigned as a scanner.',
      refType: NotificationRefType.EVENT,
      refId: '550e8400-e29b-41d4-a716-446655440012',
    });

    const unreadA = await request(server)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(unreadA.body).toEqual({ data: { unreadCount: 2 } });

    const listA = await request(server)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(listA.body.data).toHaveLength(2);
    expect(listA.body.meta).toEqual({ page: 1, limit: 20, total: 2 });

    const firstId = listA.body.data[0].id as string;

    // User B cannot mark User A's notification read -> 404 NOTIFICATION_NOT_FOUND
    const foreignRead = await request(server)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);
    expect(foreignRead.body.error).toBe(ErrorCode.NOTIFICATION_NOT_FOUND);

    // Malformed UUID -> 400 VALIDATION_FAILED
    await request(server)
      .patch('/api/v1/notifications/not-a-uuid/read')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(400);

    // Mark one read + idempotent second call -> both return 200 with same readAt
    const read1 = await request(server)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(read1.body.data.readAt).toEqual(expect.any(String));

    const read2 = await request(server)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(read2.body.data.readAt).toBe(read1.body.data.readAt);

    // Mark all remaining unread for User A -> updatedCount: 1
    const readAllA = await request(server)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(readAllA.body).toEqual({ data: { updatedCount: 1 } });

    // User A unread = 0, User B unread still = 1
    const unreadA2 = await request(server)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(unreadA2.body).toEqual({ data: { unreadCount: 0 } });

    const unreadB = await request(server)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(200);
    expect(unreadB.body).toEqual({ data: { unreadCount: 1 } });
  });

  it('enforces Super Admin authorization and supports listing, suspending, and reactivating organizations', async () => {
    const server = app.getHttpServer();
    const regularUser = await createAuthenticatedUser('sa-reg', 'Regular User');
    const superAdmin = await createAuthenticatedUser('sa-root', 'Super Admin');

    await ownerClient.query(
      'UPDATE public.users SET is_super_admin = true WHERE id = $1',
      [superAdmin.id],
    );

    const org1Res = await request(server)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .send({ name: 'Alpha Society', slug: `${slugPrefix}alpha` })
      .expect(201);
    const org1Id = org1Res.body.data.id as string;

    // Non-super-admin receives 403 FORBIDDEN on all /admin/* endpoints
    const forbiddenList = await request(server)
      .get('/api/v1/admin/organizations')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);
    expect(forbiddenList.body.error).toBe(ErrorCode.FORBIDDEN);

    await request(server)
      .post(`/api/v1/admin/organizations/${org1Id}/suspend`)
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);

    // Super Admin lists organizations
    const listAll = await request(server)
      .get('/api/v1/admin/organizations?status=ACTIVE')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);
    expect(
      listAll.body.data.some((o: { id: string }) => o.id === org1Id),
    ).toBe(true);

    // Suspend ACTIVE -> SUSPENDED (200)
    const suspended = await request(server)
      .post(`/api/v1/admin/organizations/${org1Id}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);
    expect(suspended.body.data).toMatchObject({
      id: org1Id,
      status: OrganizationStatus.SUSPENDED,
      eventsCount: 0,
    });

    // Double suspend -> 409 INVALID_TRANSITION
    const doubleSuspend = await request(server)
      .post(`/api/v1/admin/organizations/${org1Id}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(409);
    expect(doubleSuspend.body.error).toBe(ErrorCode.INVALID_TRANSITION);

    // Filter status=SUSPENDED finds org1Id
    const listSuspended = await request(server)
      .get('/api/v1/admin/organizations?status=SUSPENDED')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);
    expect(
      listSuspended.body.data.some((o: { id: string }) => o.id === org1Id),
    ).toBe(true);

    // Reactivate SUSPENDED -> ACTIVE (200)
    const reactivated = await request(server)
      .post(`/api/v1/admin/organizations/${org1Id}/reactivate`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(200);
    expect(reactivated.body.data.status).toBe(OrganizationStatus.ACTIVE);

    // Double reactivate -> 409 INVALID_TRANSITION
    const doubleReactivate = await request(server)
      .post(`/api/v1/admin/organizations/${org1Id}/reactivate`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(409);
    expect(doubleReactivate.body.error).toBe(ErrorCode.INVALID_TRANSITION);

    // Unknown organization -> 404 ORGANIZATION_NOT_FOUND
    const unknownSuspend = await request(server)
      .post('/api/v1/admin/organizations/550e8400-e29b-41d4-a716-446655440099/suspend')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .expect(404);
    expect(unknownSuspend.body.error).toBe(ErrorCode.ORGANIZATION_NOT_FOUND);
  });
});
