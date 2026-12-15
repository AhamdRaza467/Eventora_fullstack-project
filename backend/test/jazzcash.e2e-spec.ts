import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { EventCategory } from '../src/events/events.enums.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { OrderStatus, PaymentStatus } from '../src/orders/orders.enums.js';
import { PaymentProviderCode } from '../src/payments/payments.enums.js';
import {
  computeJazzCashSecureHash,
  formatPktTimestamp,
} from '../src/payments/providers/jazzcash.provider.js';
import { QrCredentialService } from '../src/tickets/qr-credential.service.js';
import { TicketStatus } from '../src/tickets/tickets.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

async function cleanJazzCashTestRecords(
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

const JAZZCASH_ENV_KEYS = [
  'PAYMENT_PROVIDER',
  'JAZZCASH_MERCHANT_ID',
  'JAZZCASH_PASSWORD',
  'JAZZCASH_INTEGRITY_SALT',
  'JAZZCASH_RETURN_URL',
  'JAZZCASH_CHECKOUT_URL',
  'JAZZCASH_INQUIRY_URL',
] as const;

describe('JazzCashProvider & Endpoints PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp10-jc-';
  const slugPrefix = 'cp10-jc-slug-';
  const testMerchantId = 'MC_E2E_01';
  const testSalt = 'e2e-integrity-salt-secret';

  const savedEnv = new Map<string, string | undefined>();

  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerClient: pg.Client;
  let usersService: UsersService;
  let jwtService: JwtService;
  let qrService: QrCredentialService;

  beforeAll(async () => {
    for (const key of JAZZCASH_ENV_KEYS) {
      savedEnv.set(key, process.env[key]);
    }
    process.env.PAYMENT_PROVIDER = 'jazzcash';
    process.env.JAZZCASH_MERCHANT_ID = testMerchantId;
    process.env.JAZZCASH_PASSWORD = 'e2e-gateway-password';
    process.env.JAZZCASH_INTEGRITY_SALT = testSalt;
    process.env.JAZZCASH_RETURN_URL =
      'http://localhost:3000/api/v1/payments/jazzcash/return';
    process.env.JAZZCASH_CHECKOUT_URL =
      'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionizer/DoTransaction';
    process.env.JAZZCASH_INQUIRY_URL =
      'https://sandbox.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire';

    ownerClient = await createElevatedTestClient();
    await cleanJazzCashTestRecords(ownerClient, emailPrefix, slugPrefix);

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
    qrService = app.get(QrCredentialService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await cleanJazzCashTestRecords(ownerClient, emailPrefix, slugPrefix);
  });

  afterAll(async () => {
    await cleanJazzCashTestRecords(ownerClient, emailPrefix, slugPrefix);
    await app.close();
    await ownerClient.end();

    for (const key of JAZZCASH_ENV_KEYS) {
      const prev = savedEnv.get(key);
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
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
      accessToken,
    };
  }

  async function setupEvent(adminToken: string, slugSuffix: string) {
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `JC Org ${slugSuffix}`, slug: `${slugPrefix}${slugSuffix}` })
      .expect(201);
    const orgId = orgRes.body.data.id as string;

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'JazzCash Integration Event',
        category: EventCategory.TECHNOLOGY,
        description: 'Testing JazzCash hosted checkout and server callbacks.',
        venue: 'Expo Center',
        startTime: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 6 * 24 * 3600 * 1000).toISOString(),
        capacity: 50,
      })
      .expect(201);
    const eventId = eventRes.body.data.id as string;

    const ttRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'General Admission', pricePaisa: 150000, quantity: 10 })
      .expect(201);
    const ticketTypeId = ttRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    return { orgId, eventId, ticketTypeId };
  }

  it('initiates signed JazzCash POST redirect, blocks tampered returns/IPNs, verifies return server-side, issues QR tickets, and keeps IPN idempotent', async () => {
    const admin = await createAuthenticatedUser('admin1');
    const buyer = await createAuthenticatedUser('buyer1');
    const { eventId, ticketTypeId } = await setupEvent(admin.accessToken, 'ok');

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId,
        ticketTypeId,
        quantity: 2,
        attendees: [{ name: 'Alice Khan' }, { name: 'Bilal Ahmed' }],
      })
      .expect(201);
    const orderId = orderRes.body.data.id as string;

    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({})
      .expect(200);

    const paymentId = payRes.body.data.paymentId as string;
    const redirect = payRes.body.data.redirect;
    const merchantReference = redirect.fields.pp_TxnRefNo as string;
    expect(payRes.body.data.paymentStatus).toBe(PaymentStatus.INITIATED);
    expect(merchantReference).toMatch(/^T[A-Z0-9]{18}$/);
    expect(redirect.method).toBe('POST');
    expect(redirect.url).toContain('DoTransaction');
    expect(redirect.fields.pp_MerchantID).toBe(testMerchantId);
    expect(redirect.fields.pp_Amount).toBe('300000');
    expect(redirect.fields.pp_TxnCurrency).toBe('PKR');
    expect(redirect.fields.pp_SecureHash).toMatch(/^[0-9A-F]{64}$/);

    // 1. Tampered IPN must be rejected (400 VALIDATION_FAILED)
    await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/ipn')
      .send({
        pp_MerchantID: testMerchantId,
        pp_TxnRefNo: merchantReference,
        pp_Amount: '300000',
        pp_TxnCurrency: 'PKR',
        pp_ResponseCode: '000',
        pp_SecureHash: 'F'.repeat(64),
      })
      .expect(400)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.VALIDATION_FAILED);
      });

    // 1b. Signed callback missing pp_MerchantID must also be rejected (400 / unverified)
    const missingMerchantFields: Record<string, string> = {
      pp_TxnRefNo: merchantReference,
      pp_Amount: '300000',
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '000',
    };
    missingMerchantFields.pp_SecureHash = computeJazzCashSecureHash(
      missingMerchantFields,
      testSalt,
    );
    await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/ipn')
      .send(missingMerchantFields)
      .expect(400)
      .expect((res) => {
        expect(res.body.error).toBe(ErrorCode.VALIDATION_FAILED);
      });

    // 2. Tampered browser return redirects safely without confirming payment
    const badReturnRes = await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/return')
      .type('form')
      .send({
        pp_MerchantID: testMerchantId,
        pp_TxnRefNo: merchantReference,
        pp_ResponseCode: '000',
        pp_SecureHash: '0'.repeat(64),
      })
      .expect(303);
    expect(badReturnRes.headers.location).toBe(
      'http://localhost:5173/orders?payment=unverified',
    );

    // 3. Genuine signed JazzCash browser POST return confirms order & issues tickets
    const signedSuccessFields: Record<string, string> = {
      pp_Version: '1.1',
      pp_MerchantID: testMerchantId,
      pp_TxnRefNo: merchantReference,
      pp_Amount: '300000',
      pp_TxnCurrency: 'PKR',
      pp_TxnDateTime: formatPktTimestamp(new Date()),
      pp_ResponseCode: '000',
      pp_ResponseMessage: 'Thank you for Using JazzCash',
      pp_RetrievalReferenceNo: 'JC-RET-1001',
    };
    signedSuccessFields.pp_SecureHash = computeJazzCashSecureHash(
      signedSuccessFields,
      testSalt,
    );

    const goodReturnRes = await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/return')
      .type('form')
      .send(signedSuccessFields)
      .expect(303);
    expect(goodReturnRes.headers.location).toBe(
      `http://localhost:5173/orders/${orderId}?payment=returned`,
    );

    // 4. Duplicate IPN is idempotent and does not issue extra tickets
    const dupIpnRes = await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/ipn')
      .send(signedSuccessFields)
      .expect(200);
    expect(dupIpnRes.body.data.orderStatus).toBe(OrderStatus.PAID);
    expect(dupIpnRes.body.data.paymentStatus).toBe(PaymentStatus.SUCCESSFUL);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    expect(detailRes.body.data.status).toBe(OrderStatus.PAID);
    expect(detailRes.body.data.payment.provider).toBe(PaymentProviderCode.JAZZCASH);
    expect(detailRes.body.data.tickets).toHaveLength(2);

    for (const t of detailRes.body.data.tickets as Array<{
      id: string;
      status: string;
      qrValue: string;
    }>) {
      expect(t.status).toBe(TicketStatus.ISSUED);
      expect(qrService.verifyQrValue(t.qrValue).ticketId).toBe(t.id);
    }

    // Verify pp_SecureHash is stripped from sanitized last_provider_payload in DB
    const payRow = (await dataSource.query(
      `SELECT last_provider_payload FROM public.payments WHERE id = $1`,
      [paymentId],
    )) as Array<{ last_provider_payload: Record<string, unknown> }>;
    expect(payRow[0]?.last_provider_payload).not.toHaveProperty('pp_SecureHash');

    const ttRow = (await dataSource.query(
      `SELECT sold FROM public.ticket_types WHERE id = $1`,
      [ticketTypeId],
    )) as Array<{ sold: number }>;
    expect(ttRow[0]?.sold).toBe(2);
  });

  it('reconciles a pending JazzCash payment via PaymentInquiry on throttled GET /orders/:orderId and handles failed IPNs', async () => {
    const admin = await createAuthenticatedUser('admin2');
    const buyer = await createAuthenticatedUser('buyer2');
    const { eventId, ticketTypeId } = await setupEvent(admin.accessToken, 'inq');

    // A) Pending IPN -> mocked PaymentInquiry success -> PAID
    const order1Res = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId,
        ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Pending Buyer' }],
      })
      .expect(201);
    const order1Id = order1Res.body.data.id as string;

    const pay1Res = await request(app.getHttpServer())
      .post(`/api/v1/orders/${order1Id}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({})
      .expect(200);
    const ref1 = pay1Res.body.data.redirect.fields.pp_TxnRefNo as string;

    const pendingFields: Record<string, string> = {
      pp_MerchantID: testMerchantId,
      pp_TxnRefNo: ref1,
      pp_Amount: '150000',
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '124',
      pp_ResponseMessage: 'Pending confirmation',
    };
    pendingFields.pp_SecureHash = computeJazzCashSecureHash(pendingFields, testSalt);

    await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/ipn')
      .send(pendingFields)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.paymentStatus).toBe(PaymentStatus.PENDING);
        expect(res.body.data.orderStatus).toBe(OrderStatus.PENDING_PAYMENT);
      });

    const inquiryRespFields: Record<string, string> = {
      pp_ResponseCode: '000',
      pp_PaymentResponseCode: '121',
      pp_Status: 'Completed',
      pp_TxnRefNo: ref1,
      pp_Amount: '150000',
      pp_TxnDateTime: formatPktTimestamp(new Date()),
      pp_RetrievalReferenceNo: 'JC-INQ-2002',
    };
    inquiryRespFields.pp_SecureHash = computeJazzCashSecureHash(
      inquiryRespFields,
      testSalt,
    );

    // Clear the 15-second poll cooldown written by the PENDING IPN so GET /orders/:id invokes getStatus()
    await ownerClient.query(
      `UPDATE public.payments
          SET last_checked_at = now() - interval '20 seconds'
        WHERE merchant_ref = $1`,
      [ref1],
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(inquiryRespFields), { status: 200 }),
    );

    const detail1Res = await request(app.getHttpServer())
      .get(`/api/v1/orders/${order1Id}`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);
    expect(detail1Res.body.data.status).toBe(OrderStatus.PAID);
    expect(detail1Res.body.data.tickets).toHaveLength(1);

    // B) Failed IPN -> EXPIRED order + FAILED payment
    const order2Res = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({
        eventId,
        ticketTypeId,
        quantity: 1,
        attendees: [{ name: 'Failed Buyer' }],
      })
      .expect(201);
    const order2Id = order2Res.body.data.id as string;

    const pay2Res = await request(app.getHttpServer())
      .post(`/api/v1/orders/${order2Id}/pay`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({})
      .expect(200);
    const ref2 = pay2Res.body.data.redirect.fields.pp_TxnRefNo as string;

    const failedFields: Record<string, string> = {
      pp_MerchantID: testMerchantId,
      pp_TxnRefNo: ref2,
      pp_Amount: '150000',
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '157',
      pp_ResponseMessage: 'Declined by issuer',
    };
    failedFields.pp_SecureHash = computeJazzCashSecureHash(failedFields, testSalt);

    await request(app.getHttpServer())
      .post('/api/v1/payments/jazzcash/ipn')
      .send(failedFields)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.paymentStatus).toBe(PaymentStatus.FAILED);
        expect(res.body.data.orderStatus).toBe(OrderStatus.EXPIRED);
      });
  });
});
