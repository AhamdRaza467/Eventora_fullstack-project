import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { AppException } from '../src/common/errors/app.exception.js';
import { ErrorCode } from '../src/common/errors/error-codes.js';
import { configureApp } from '../src/common/setup-app.js';
import { MAIL_TRANSPORT, type MailTransporter } from '../src/mail/mail.constants.js';
import { MailService } from '../src/mail/mail.service.js';
import { UserStatus } from '../src/users/users.enums.js';
import { UsersService } from '../src/users/users.service.js';
import {
  createElevatedTestClient,
  deleteTestUsersByEmailPrefix,
} from './helpers/test-db.helper.js';

describe('UsersModule & MailModule PostgreSQL Integration (e2e)', () => {
  const emailPrefix = 'cp2-users-';
  let app: INestApplication;
  let dataSource: DataSource;
  let usersService: UsersService;
  let mailService: MailService;
  let ownerClient: pg.Client;
  let sendMailMock: ReturnType<typeof vi.fn<MailTransporter['sendMail']>>;

  beforeAll(async () => {
    ownerClient = await createElevatedTestClient();
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);

    sendMailMock = vi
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
    mailService = app.get(MailService);
  });

  afterEach(async () => {
    sendMailMock.mockReset();
    sendMailMock.mockResolvedValue({ messageId: 'mocked-id' });
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
  });

  afterAll(async () => {
    await deleteTestUsersByEmailPrefix(ownerClient, emailPrefix);
    await app.close();
    await ownerClient.end();
  });

  it('uses eventora_test as eventora_app and mocks MailModule transport inside AppModule', async () => {
    const dbInfo = (await dataSource.query(
      'SELECT current_database() AS db, current_user AS usr',
    )) as Array<{ db: string; usr: string }>;

    expect(dbInfo[0]).toEqual({ db: 'eventora_test', usr: 'eventora_app' });

    const delivered = await mailService.sendVerificationOtp(
      `${emailPrefix}mail@example.com`,
      '123456',
    );
    expect(delivered).toEqual({ delivered: true });
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    sendMailMock.mockRejectedValueOnce(
      Object.assign(new Error('SMTP down'), { code: 'ETIMEDOUT' }),
    );
    const failed = await mailService.sendPasswordResetOtp(
      `${emailPrefix}mail@example.com`,
      '654321',
    );
    expect(failed).toEqual({ delivered: false });
  });

  it('persists UserEntity matching M02 schema and enforces unique email + check constraints', async () => {
    const created = await usersService.createPendingUser({
      name: '  Amina Tariq  ',
      email: `  ${emailPrefix}Amina@Example.COM `,
      passwordHash: '$2b$10$examplehashvalueexamplehashvalue123456',
      rollNumber: '  BCS-042  ',
    });

    expect(created.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(created.name).toBe('Amina Tariq');
    expect(created.email).toBe(`${emailPrefix}amina@example.com`);
    expect(created.rollNumber).toBe('BCS-042');
    expect(created.status).toBe(UserStatus.PENDING_VERIFICATION);
    expect(created.isSuperAdmin).toBe(false);
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);

    const found = await usersService.findByEmail(` ${emailPrefix}AMINA@example.com `);
    expect(found?.id).toBe(created.id);

    // Duplicate email rejected with 409 EMAIL_TAKEN
    await expect(
      usersService.createPendingUser({
        name: 'Duplicate User',
        email: `${emailPrefix}amina@example.com`,
        passwordHash: 'hash',
        rollNumber: null,
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.EMAIL_TAKEN,
    });

    // Database ck_users_name constraint still guards invalid short names
    await expect(
      usersService.createPendingUser({
        name: 'A',
        email: `${emailPrefix}badname@example.com`,
        passwordHash: 'hash',
        rollNumber: null,
      }),
    ).rejects.toMatchObject({
      driverError: { code: '23514', constraint: 'ck_users_name' },
    });
  });

  it('activates pending user atomically, enforces getMe status rules, and supports EntityManager transactions', async () => {
    const pending = await usersService.createPendingUser({
      name: 'Bilal',
      email: `${emailPrefix}bilal@example.com`,
      passwordHash: 'old-hash',
      rollNumber: null,
    });

    // Pending user cannot pass getMe or updatePasswordHash
    await expect(usersService.getMe(pending.id)).rejects.toBeInstanceOf(AppException);
    await expect(usersService.getMe(pending.id)).rejects.toMatchObject({
      errorCode: ErrorCode.ACCOUNT_NOT_ACTIVE,
    });
    await expect(
      usersService.updatePasswordHash(pending.id, 'new-hash'),
    ).resolves.toBe(false);

    // Transactional activation + password update via EntityManager
    await dataSource.transaction(async (manager) => {
      const activated = await usersService.activatePendingUser(pending.id, manager);
      expect(activated).toBe(true);

      // Re-activating an already-ACTIVE user returns false (0 affected rows)
      const secondActivation = await usersService.activatePendingUser(pending.id, manager);
      expect(secondActivation).toBe(false);

      const passwordUpdated = await usersService.updatePasswordHash(
        pending.id,
        'updated-hash',
        manager,
      );
      expect(passwordUpdated).toBe(true);
    });

    const me = await usersService.getMe(pending.id);
    expect(me).toEqual({
      id: pending.id,
      name: 'Bilal',
      email: `${emailPrefix}bilal@example.com`,
      rollNumber: null,
      status: UserStatus.ACTIVE,
      isSuperAdmin: false,
    });
    expect(me).not.toHaveProperty('passwordHash');

    // Suspend user in PostgreSQL -> getMe returns 403 ACCOUNT_NOT_ACTIVE
    await dataSource.query("UPDATE public.users SET status = 'SUSPENDED' WHERE id = $1", [
      pending.id,
    ]);
    await expect(usersService.getMe(pending.id)).rejects.toMatchObject({
      errorCode: ErrorCode.ACCOUNT_NOT_ACTIVE,
    });

    // Missing user -> 401 UNAUTHORIZED
    await expect(
      usersService.getMe('550e8400-e29b-41d4-a716-446655440000'),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });
  });

  it('handles concurrent activatePendingUser attempts atomically (exactly one true, one false) and updates updatedAt', async () => {
    const pending = await usersService.createPendingUser({
      name: 'Concurrent User',
      email: `${emailPrefix}concurrent@example.com`,
      passwordHash: 'bcrypt-hash',
      rollNumber: null,
    });

    const initialUpdatedAt = pending.updatedAt.getTime();
    await new Promise((resolve) => setTimeout(resolve, 25));

    const results = await Promise.all([
      dataSource.transaction((manager) =>
        usersService.activatePendingUser(pending.id, manager),
      ),
      dataSource.transaction((manager) =>
        usersService.activatePendingUser(pending.id, manager),
      ),
    ]);

    expect(results.filter((r) => r === true)).toHaveLength(1);
    expect(results.filter((r) => r === false)).toHaveLength(1);

    const updatedUser = await usersService.findById(pending.id);
    expect(updatedUser?.status).toBe(UserStatus.ACTIVE);
    expect(updatedUser?.updatedAt).toBeInstanceOf(Date);
    expect(updatedUser!.updatedAt.getTime()).toBeGreaterThan(initialUpdatedAt);
  });
});
