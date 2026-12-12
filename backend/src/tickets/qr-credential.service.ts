import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class QrCredentialService {
  private readonly qrSecret: string;

  constructor(private readonly configService: ConfigService) {
    this.qrSecret = this.configService.get<string>('auth.qrSecret', '');
    if (!this.qrSecret) {
      throw new Error('Missing QR_SECRET configuration.');
    }
  }

  /**
   * Produces `<ticketId>.<base64url(HMAC-SHA256(ticketId, QR_SECRET))>`
   * with zero personal data inside the QR payload (02 §11).
   */
  signTicketId(ticketId: string): string {
    const signature = crypto
      .createHmac('sha256', this.qrSecret)
      .update(ticketId)
      .digest('base64url');
    return `${ticketId}.${signature}`;
  }

  verifyQrValue(qrValue: string): { valid: boolean; ticketId?: string } {
    const parts = qrValue.trim().split('.');
    if (parts.length !== 2) {
      return { valid: false };
    }
    const [ticketId, providedSig] = parts;
    if (!ticketId || !providedSig || !UUID_V4_REGEX.test(ticketId)) {
      return { valid: false };
    }

    const expectedSig = crypto
      .createHmac('sha256', this.qrSecret)
      .update(ticketId)
      .digest('base64url');

    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return { valid: false };
    }

    return { valid: true, ticketId: ticketId.toLowerCase() };
  }
}
