import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { MAIL_TRANSPORT, type MailTransporter } from './mail.constants.js';
import { MailService } from './mail.service.js';

@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): MailTransporter => {
        const host = configService.get<string>('mail.host', 'localhost');
        const port = configService.get<number>('mail.port', 1025);
        const user = configService.get<string>('mail.user', '');
        const pass = configService.get<string>('mail.pass', '');

        return nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          ...(user && pass ? { auth: { user, pass } } : {}),
        });
      },
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
