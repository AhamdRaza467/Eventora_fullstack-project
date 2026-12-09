import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import nodemailer from 'nodemailer';
import { MAIL_TRANSPORT } from './mail.constants.js';
import {
  buildSmtpTransportOptions,
  MailModule,
  SMTP_CONNECTION_TIMEOUT_MS,
  SMTP_GREETING_TIMEOUT_MS,
  SMTP_SOCKET_TIMEOUT_MS,
} from './mail.module.js';

function createMockConfig(values: Record<string, unknown>): ConfigService {
  return {
    get: <T>(key: string, fallback?: T): T =>
      (key in values ? values[key] : fallback) as T,
  } as unknown as ConfigService;
}

describe('MailModule transport factory', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds non-secure local SMTP options with explicit timeouts and omits auth when empty', () => {
    const config = createMockConfig({
      'mail.host': 'localhost',
      'mail.port': 1025,
      'mail.user': '',
      'mail.pass': '',
    });

    const options = buildSmtpTransportOptions(config);

    expect(options).toEqual({
      host: 'localhost',
      port: 1025,
      secure: false,
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });
    expect(options).not.toHaveProperty('auth');
  });

  it('enables secure TLS on port 465 and includes auth when user and pass are set', () => {
    const config = createMockConfig({
      'mail.host': 'smtp.gmail.com',
      'mail.port': 465,
      'mail.user': 'sender@eventora.com',
      'mail.pass': 'app-password',
    });

    const options = buildSmtpTransportOptions(config);

    expect(options).toEqual({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      auth: {
        user: 'sender@eventora.com',
        pass: 'app-password',
      },
    });
  });

  it('wires MAIL_TRANSPORT provider via nodemailer.createTransport with configured options', async () => {
    const fakeTransport = { sendMail: vi.fn() };
    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue(fakeTransport as unknown as ReturnType<typeof nodemailer.createTransport>);

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              mail: {
                host: 'sandbox.smtp.mailtrap.io',
                port: 587,
                user: 'trap-user',
                pass: 'trap-pass',
                from: 'Eventora <noreply@eventora.test>',
              },
            }),
          ],
        }),
        MailModule,
      ],
    }).compile();

    const transport = moduleRef.get(MAIL_TRANSPORT);
    expect(transport).toBe(fakeTransport);
    expect(createTransportSpy).toHaveBeenCalledWith({
      host: 'sandbox.smtp.mailtrap.io',
      port: 587,
      secure: false,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      auth: {
        user: 'trap-user',
        pass: 'trap-pass',
      },
    });
  });
});
