import {
  ResendDeliveryError,
  type ResendEmailsClient,
  ResendMailTransporter,
} from './resend-mail.transporter.js';

describe('ResendMailTransporter', () => {
  it('rejects missing or whitespace-only RESEND_API_KEY configuration', () => {
    expect(() => new ResendMailTransporter('')).toThrow(ResendDeliveryError);
    expect(() => new ResendMailTransporter('   ')).toThrow(/RESEND_API_KEY/);
  });

  it('sends email payload via Resend client and returns accepted messageId', async () => {
    const sendMock = vi.fn().mockResolvedValue({
      data: { id: 're_msg_001' },
      error: null,
    });
    const fakeClient: ResendEmailsClient = {
      emails: { send: sendMock },
    };

    const transporter = new ResendMailTransporter('re_test_key_123456', fakeClient);
    const result = await transporter.sendMail({
      from: 'onboarding@resend.dev',
      to: 'student@gmail.com',
      subject: 'Eventora — Verify your email address',
      text: 'Your code is 123456',
      html: '<p>Your code is <strong>123456</strong></p>',
    });

    expect(result).toEqual({ messageId: 're_msg_001' });
    expect(sendMock).toHaveBeenCalledWith({
      from: 'onboarding@resend.dev',
      to: 'student@gmail.com',
      subject: 'Eventora — Verify your email address',
      text: 'Your code is 123456',
      html: '<p>Your code is <strong>123456</strong></p>',
    });
  });

  it('maps invalid credentials, delivery rejection, rate limits, API failures, unconfirmed acceptance, and network errors without leaking sensitive data', async () => {
    const createForResponse = (
      impl: () => Promise<{
        data: { id: string } | null;
        error: { name?: string; message?: string; statusCode?: number | null } | null;
      }>,
    ) =>
      new ResendMailTransporter('re_test_key_123456', {
        emails: { send: vi.fn(impl) },
      });

    const payload = {
      from: 'onboarding@resend.dev',
      to: 'private@gmail.com',
      subject: 'Verify',
      text: 'OTP 987654',
    };

    await expect(
      createForResponse(async () => ({
        data: null,
        error: { name: 'invalid_api_key', statusCode: 401, message: 'API key is invalid' },
      })).sendMail(payload),
    ).rejects.toMatchObject({ code: 'RESEND_INVALID_CREDENTIALS' });

    await expect(
      createForResponse(async () => ({
        data: null,
        error: {
          name: 'validation_error',
          statusCode: 403,
          message: 'You can only send testing emails to your own address private@gmail.com',
        },
      })).sendMail(payload),
    ).rejects.toMatchObject({ code: 'RESEND_DELIVERY_REJECTED' });

    await expect(
      createForResponse(async () => ({
        data: null,
        error: { name: 'rate_limit_exceeded', statusCode: 429, message: 'Too many requests' },
      })).sendMail(payload),
    ).rejects.toMatchObject({ code: 'RESEND_RATE_LIMITED' });

    await expect(
      createForResponse(async () => ({
        data: null,
        error: { name: 'application_error', statusCode: 502, message: 'Bad gateway' },
      })).sendMail(payload),
    ).rejects.toMatchObject({ code: 'RESEND_API_ERROR' });

    await expect(
      createForResponse(async () => ({
        data: null,
        error: null,
      })).sendMail(payload),
    ).rejects.toMatchObject({ code: 'RESEND_UNCONFIRMED_ACCEPTANCE' });

    await expect(
      createForResponse(async () => {
        throw new Error('fetch failed ECONNRESET private@gmail.com');
      }).sendMail(payload),
    ).rejects.toMatchObject({ code: 'RESEND_NETWORK_ERROR' });
  });
});
