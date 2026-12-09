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

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: params.to,
        subject: params.subject,
        text,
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
