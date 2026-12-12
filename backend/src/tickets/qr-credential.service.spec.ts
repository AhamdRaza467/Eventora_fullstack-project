import { ConfigService } from '@nestjs/config';
import { QrCredentialService } from './qr-credential.service.js';

describe('QrCredentialService', () => {
  const secret = '0123456789abcdef0123456789abcdef';
  const ticketId = '550e8400-e29b-41d4-a716-446655440000';
  let service: QrCredentialService;

  beforeEach(() => {
    service = new QrCredentialService({
      get: vi.fn().mockReturnValue(secret),
    } as unknown as ConfigService);
  });

  it('signs ticket IDs as <uuid>.<base64url-hmac> without embedding personal data and verifies timing-safely', () => {
    const qrValue = service.signTicketId(ticketId);
    expect(qrValue.startsWith(`${ticketId}.`)).toBe(true);
    expect(qrValue.split('.')).toHaveLength(2);

    expect(service.verifyQrValue(qrValue)).toEqual({
      valid: true,
      ticketId,
    });
    expect(service.verifyQrValue(`${qrValue}tamper`)).toEqual({
      valid: false,
    });
    expect(service.verifyQrValue('not-a-uuid.signature')).toEqual({
      valid: false,
    });
  });
});
