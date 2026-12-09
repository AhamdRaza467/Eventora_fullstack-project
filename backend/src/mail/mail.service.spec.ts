import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { MAIL_TRANSPORT, type MailTransporter } from './mail.constants.js';
import { MailService } from './mail.service.js';

describe('MailService', () => {
  let mailService: MailService;
  let sendMailMock: ReturnType<typeof vi.fn<MailTransporter['sendMail']>>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    sendMailMock = vi.fn<MailTransporter['sendMail']>().mockResolvedValue({ messageId: 'msg-1' });
    warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        MailService,
        {
          provide: MAIL_TRANSPORT,
          useValue: { sendMail: sendMailMock },
        },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string, fallback?: unknown) =>
              key === 'mail.from' ? 'no-reply@eventora.test' : fallback,
          },
        },
      ],
    }).compile();

    mailService = moduleRef.get(MailService);
    logSpy.mockClear();
    warnSpy.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends verification OTP email via injected transport without logging sensitive data', async () => {
    const result = await mailService.sendVerificationOtp('student@example.com', '482913');

    expect(result).toEqual({ delivered: true });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const payload = sendMailMock.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      from: 'no-reply@eventora.test',
      to: 'student@example.com',
      subject: 'Eventora — Verify your email address',
    });
    expect(payload?.text).toContain('482913');
    expect(payload?.text).toContain('10 minutes');
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('sends password reset OTP email with custom expiry', async () => {
    const result = await mailService.sendPasswordResetOtp('student@example.com', '910274', 15);

    expect(result).toEqual({ delivered: true });
    const payload = sendMailMock.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      from: 'no-reply@eventora.test',
      to: 'student@example.com',
      subject: 'Eventora — Password recovery code',
    });
    expect(payload?.text).toContain('910274');
    expect(payload?.text).toContain('15 minutes');
  });

  it('returns { delivered: false } on transport error without leaking OTP, email, or SMTP error details', async () => {
    const smtpError = Object.assign(
      new Error('550 Failed for student@example.com with pass=smtp_secret_pass and otp=654321'),
      { code: 'ECONNREFUSED' },
    );
    sendMailMock.mockRejectedValueOnce(smtpError);

    const result = await mailService.sendVerificationOtp('student@example.com', '654321');

    expect(result).toEqual({ delivered: false });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = String(warnSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('EMAIL_VERIFICATION');
    expect(logged).toContain('Error:ECONNREFUSED');
    expect(logged).not.toContain('student@example.com');
    expect(logged).not.toContain('654321');
    expect(logged).not.toContain('smtp_secret_pass');
  });
});
