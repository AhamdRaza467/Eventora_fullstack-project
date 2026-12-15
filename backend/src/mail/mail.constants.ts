export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

export interface MailMessagePayload {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailTransporter {
  sendMail(options: MailMessagePayload): Promise<unknown>;
}

export interface MailDeliveryResult {
  delivered: boolean;
}
