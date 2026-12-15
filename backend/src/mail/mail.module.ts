import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import { MAIL_TRANSPORT, type MailTransporter } from './mail.constants.js';
import { MailService } from './mail.service.js';
import { ResendMailTransporter } from './resend-mail.transporter.js';

export const SMTP_CONNECTION_TIMEOUT_MS = 5_000;
export const SMTP_GREETING_TIMEOUT_MS = 5_000;
export const SMTP_SOCKET_TIMEOUT_MS = 10_000;

export function resolveMailProvider(
  configService: ConfigService,
): 'smtp' | 'resend' {
  const configured = configService.get<string>('mail.provider', '').trim().toLowerCase();
  if (configured === 'resend' || configured === 'smtp') {
    return configured;
  }
  const resendApiKey = configService.get<string>('mail.resendApiKey', '').trim();
  return resendApiKey ? 'resend' : 'smtp';
}

export function buildMailTransporter(
  configService: ConfigService,
): MailTransporter {
  if (resolveMailProvider(configService) === 'resend') {
    const apiKey = configService.get<string>('mail.resendApiKey', '').trim();
    return new ResendMailTransporter(apiKey);
  }
  return nodemailer.createTransport(buildSmtpTransportOptions(configService));
}

export function buildSmtpTransportOptions(
  configService: ConfigService,
): SMTPTransport.Options {
  const host = configService.get<string>('mail.host', 'localhost');
  const port = configService.get<number>('mail.port', 1025);
  const user = configService.get<string>('mail.user', '');
  const pass = configService.get<string>('mail.pass', '');

  return {
    host,
    port,
    secure: port === 465,
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    ...(user && pass ? { auth: { user, pass } } : {}),
  };
}

@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): MailTransporter =>
        buildMailTransporter(configService),
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
