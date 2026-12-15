import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  MAIL_TRANSPORT,
  type MailDeliveryResult,
  type MailTransporter,
} from './mail.constants.js';

type OtpMailPurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';

interface OtpEmailParams {
  to: string;
  purpose: OtpMailPurpose;
  subject: string;
  actionLine: string;
  otp: string;
  expiresInMinutes: number;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildOtpEmailHtml(params: OtpEmailParams): string {
  const safeHeading =
    params.purpose === 'EMAIL_VERIFICATION'
      ? 'Verify your email address'
      : 'Reset your Eventora password';
  const safeAction = escapeHtml(params.actionLine);
  const safeOtp = escapeHtml(params.otp);
  const expires = Number(params.expiresInMinutes);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(params.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f7f9;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px;border-bottom:1px solid #e5e7eb;background-color:#ffffff;">
                <span style="font-size:16px;font-weight:700;letter-spacing:0.08em;color:#111827;text-transform:uppercase;">EVENTORA</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:700;color:#111827;">${safeHeading}</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#374151;">${safeAction}</p>
                <div style="margin:0 0 20px;padding:18px 20px;background-color:#f3f4f6;border:1px solid #e5e7eb;border-radius:10px;text-align:center;">
                  <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.24em;color:#111827;">${safeOtp}</span>
                </div>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#4b5563;">
                  Enter this 6-digit code in Eventora to continue. This code expires in <strong>${expires} minutes</strong> and can only be used once.
                </p>
                <p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">
                  If you did not request this email, you can safely ignore it. Never share this verification code with anyone.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
                Eventora &middot; Event Ticketing &amp; Verification
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function extractSafeErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'UnknownError';
  }
  const maybeCode = (error as { code?: unknown }).code;
  if (typeof maybeCode === 'string' && /^[A-Z0-9_]{1,40}$/.test(maybeCode)) {
    return `${error.name}:${maybeCode}`;
  }
  return error.name;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly fromAddress: string;

  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transporter: MailTransporter,
    configService: ConfigService,
  ) {
    this.fromAddress = configService.get<string>(
      'mail.from',
      'noreply@eventora.local',
    );
  }

  async sendVerificationOtp(
    email: string,
    otp: string,
    expiresInMinutes = 10,
  ): Promise<MailDeliveryResult> {
    return this.sendOtpEmail({
      to: email,
      purpose: 'EMAIL_VERIFICATION',
      subject: 'Eventora — Verify your email address',
      actionLine: 'Use this verification code to activate your Eventora account:',
      otp,
      expiresInMinutes,
    });
  }

  async sendPasswordResetOtp(
    email: string,
    otp: string,
    expiresInMinutes = 10,
  ): Promise<MailDeliveryResult> {
    return this.sendOtpEmail({
      to: email,
      purpose: 'PASSWORD_RESET',
      subject: 'Eventora — Password recovery code',
      actionLine: 'Use this code to reset your Eventora account password:',
      otp,
      expiresInMinutes,
    });
  }

  private async sendOtpEmail(params: OtpEmailParams): Promise<MailDeliveryResult> {
    const text = [
      params.actionLine,
      '',
      params.otp,
      '',
      `This code expires in ${params.expiresInMinutes} minutes and can only be used once.`,
      'If you did not request this email, you can safely ignore it.',
    ].join('\n');
    const html = buildOtpEmailHtml(params);

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: params.to,
        subject: params.subject,
        text,
        html,
      });
      return { delivered: true };
    } catch (error) {
      this.logger.warn(
        `Failed to deliver ${params.purpose} OTP email (${extractSafeErrorSummary(error)})`,
      );
      return { delivered: false };
    }
  }
}
