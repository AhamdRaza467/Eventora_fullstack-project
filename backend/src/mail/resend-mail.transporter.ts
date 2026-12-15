import { Resend } from 'resend';
import type { MailMessagePayload, MailTransporter } from './mail.constants.js';

export const RESEND_REQUEST_TIMEOUT_MS = 10_000;

export class ResendDeliveryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ResendDeliveryError';
  }
}

export type ResendEmailsClient = {
  emails: {
    send: (payload: {
      from: string;
      to: string;
      subject: string;
      text: string;
      html?: string;
    }) => Promise<{
      data: { id: string } | null;
      error: { name?: string; message?: string; statusCode?: number | null } | null;
    }>;
  };
};

function mapResendErrorCode(error: {
  name?: string;
  statusCode?: number | null;
}): string {
  const status = error.statusCode ?? null;
  const name = (error.name ?? '').toLowerCase();

  if (
    status === 401 ||
    name === 'invalid_api_key' ||
    name === 'restricted_api_key' ||
    name === 'missing_api_key'
  ) {
    return 'RESEND_INVALID_CREDENTIALS';
  }
  if (status === 429 || name === 'rate_limit_exceeded' || name === 'daily_quota_exceeded') {
    return 'RESEND_RATE_LIMITED';
  }
  if (
    status === 403 ||
    status === 422 ||
    status === 400 ||
    name === 'validation_error' ||
    name === 'invalid_from_address' ||
    name === 'missing_required_field'
  ) {
    return 'RESEND_DELIVERY_REJECTED';
  }
  return 'RESEND_API_ERROR';
}

export class ResendMailTransporter implements MailTransporter {
  private readonly client: ResendEmailsClient;

  constructor(apiKey: string, client?: ResendEmailsClient) {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      throw new ResendDeliveryError(
        'RESEND_MISSING_CONFIG',
        'RESEND_API_KEY is missing.',
      );
    }
    this.client =
      client ?? (new Resend(trimmedKey) as unknown as ResendEmailsClient);
  }

  async sendMail(options: MailMessagePayload): Promise<{ messageId: string }> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const sendPromise = this.client.emails.send({
        from: options.from,
        to: options.to,
        subject: options.subject,
        text: options.text,
        ...(options.html ? { html: options.html } : {}),
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new ResendDeliveryError(
              'RESEND_TIMEOUT',
              'Resend API request timed out.',
            ),
          );
        }, RESEND_REQUEST_TIMEOUT_MS);
        timer.unref();
      });

      const response = await Promise.race([sendPromise, timeoutPromise]);

      if (response.error) {
        const code = mapResendErrorCode(response.error);
        throw new ResendDeliveryError(
          code,
          `Resend rejected delivery (${code}).`,
        );
      }

      const id = response.data?.id;
      if (typeof id !== 'string' || id.trim().length === 0) {
        throw new ResendDeliveryError(
          'RESEND_UNCONFIRMED_ACCEPTANCE',
          'Resend did not return an accepted message ID.',
        );
      }

      return { messageId: id };
    } catch (error) {
      if (error instanceof ResendDeliveryError) {
        throw error;
      }
      throw new ResendDeliveryError(
        'RESEND_NETWORK_ERROR',
        'Resend network request failed.',
      );
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}
