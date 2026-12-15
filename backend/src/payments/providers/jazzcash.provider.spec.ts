import crypto from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { NormalizedProviderStatus, PaymentProviderCode } from '../payments.enums.js';
import {
  computeJazzCashSecureHash,
  formatPktTimestamp,
  JazzCashProvider,
  parsePktTimestamp,
  verifyJazzCashSecureHash,
} from './jazzcash.provider.js';

function createConfig(overrides: Record<string, string> = {}): ConfigService {
  const defaults: Record<string, string> = {
    'payment.jazzcashMerchantId': 'MC00012345',
    'payment.jazzcashPassword': 'gw-test-password',
    'payment.jazzcashIntegritySalt': 'salt123456',
    'payment.jazzcashReturnUrl': 'http://localhost:5173/api/v1/payments/jazzcash/return',
    'payment.jazzcashCheckoutUrl':
      'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionizer/DoTransaction',
    'payment.jazzcashInquiryUrl':
      'https://sandbox.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire',
    'payment.jazzcashVersion': '1.1',
    ...overrides,
  };

  return {
    get: vi.fn((key: string, fallback = '') => defaults[key] ?? fallback),
  } as unknown as ConfigService;
}

describe('JazzCashProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('PKT timestamps & HMAC-SHA256 SecureHash', () => {
    it('formats and parses Asia/Karachi PKT timestamps', () => {
      // 2026-12-20T12:30:45Z = 17:30:45 PKT (+05:00)
      const formatted = formatPktTimestamp('2026-12-20T12:30:45Z');
      expect(formatted).toBe('20261220173045');

      const roundTrip = parsePktTimestamp(formatted);
      expect(roundTrip).toBe('2026-12-20T12:30:45.000Z');
      expect(parsePktTimestamp('invalid')).toBeNull();
    });

    it('sorts non-empty pp_ fields, skips empty values and pp_SecureHash, and computes uppercase HMAC-SHA256', () => {
      const salt = 'my-salt';
      const fields = {
        pp_Version: '1.1',
        pp_TxnType: '',
        pp_Amount: '150000',
        pp_MerchantID: 'MC01',
        pp_SecureHash: 'SHOULD_BE_IGNORED',
        ppmpf_1: 'ignored-because-no-pp-underscore-prefix',
      };

      // Sorted non-empty pp_ keys: pp_Amount, pp_MerchantID, pp_Version
      const expectedInput = `${salt}&150000&MC01&1.1`;
      const expectedHash = crypto
        .createHmac('sha256', salt)
        .update(expectedInput, 'utf8')
        .digest('hex')
        .toUpperCase();

      const actual = computeJazzCashSecureHash(fields, salt);
      expect(actual).toBe(expectedHash);
      expect(
        verifyJazzCashSecureHash({ ...fields, pp_SecureHash: actual }, salt),
      ).toBe(true);
      expect(
        verifyJazzCashSecureHash(
          { ...fields, pp_Amount: '1', pp_SecureHash: actual },
          salt,
        ),
      ).toBe(false);
    });
  });

  describe('unconfigured fail-closed behavior', () => {
    it('throws 503 PAYMENT_PROVIDER_UNAVAILABLE on initiate and verifyCallback when credentials are missing', async () => {
      const unconfigured = new JazzCashProvider(
        createConfig({
          'payment.jazzcashMerchantId': '',
          'payment.jazzcashPassword': '',
          'payment.jazzcashIntegritySalt': '',
        }),
      );

      expect(unconfigured.code).toBe(PaymentProviderCode.JAZZCASH);
      expect(unconfigured.isConfigured()).toBe(false);

      await expect(
        unconfigured.initiate({
          orderId: '11111111-1111-1111-1111-111111111111',
          merchantRef: 'TABCD1234',
          amountPaisa: 50000,
          currency: 'PKR',
          eventTitle: 'Event',
          expiresAt: new Date(Date.now() + 900_000),
          returnUrl: 'http://localhost:5173/orders/1',
        }),
      ).rejects.toMatchObject({
        status: 503,
      });

      expect(() => unconfigured.verifyCallback({})).toThrow();

      const status = await unconfigured.getStatus({
        merchantRef: 'TABCD1234',
        providerRef: null,
        amountPaisa: 50000,
        currency: 'PKR',
      });
      expect(status.status).toBe(NormalizedProviderStatus.UNKNOWN);
    });
  });

  describe('initiate & verifyCallback', () => {
    it('builds signed POST form redirect fields and verifies genuine callbacks', async () => {
      const provider = new JazzCashProvider(createConfig());
      const expiresAt = new Date('2026-12-20T14:00:00Z');

      const redirect = await provider.initiate({
        orderId: '22222222-2222-2222-2222-222222222222',
        merchantRef: 'T20261220ABCDEF1234',
        amountPaisa: 250000,
        currency: 'PKR',
        eventTitle: 'Lahore Tech Summit <2026>',
        expiresAt,
        returnUrl: 'http://localhost:5173/ignored',
      });

      expect(redirect.method).toBe('POST');
      expect(redirect.url).toContain('DoTransaction');
      expect(redirect.fields?.pp_MerchantID).toBe('MC00012345');
      expect(redirect.fields?.pp_TxnRefNo).toBe('T20261220ABCDEF1234');
      expect(redirect.fields?.pp_Amount).toBe('250000');
      expect(redirect.fields?.pp_TxnCurrency).toBe('PKR');
      expect(redirect.fields?.pp_TxnExpiryDateTime).toBe('20261220190000');
      expect(
        verifyJazzCashSecureHash(redirect.fields ?? {}, 'salt123456'),
      ).toBe(true);

      const callbackFields: Record<string, string> = {
        pp_Version: '1.1',
        pp_MerchantID: 'MC00012345',
        pp_TxnRefNo: 'T20261220ABCDEF1234',
        pp_Amount: '250000',
        pp_TxnCurrency: 'PKR',
        pp_TxnDateTime: '20261220185000',
        pp_ResponseCode: '000',
        pp_ResponseMessage: 'Thank you for Using JazzCash',
        pp_RetrievalReferenceNo: 'RET-998877',
      };
      callbackFields.pp_SecureHash = computeJazzCashSecureHash(
        callbackFields,
        'salt123456',
      );

      const verified = provider.verifyCallback(callbackFields);
      expect(verified.status).toBe(NormalizedProviderStatus.SUCCESSFUL);
      expect(verified.merchantReference).toBe('T20261220ABCDEF1234');
      expect(verified.providerReference).toBe('RET-998877');
      expect(verified.amountPaisa).toBe(250000);
      expect(verified.currency).toBe('PKR');
      expect(verified.providerPaidAt).toBe('2026-12-20T13:50:00.000Z');
    });

    it('maps pending, expired, failed responses and rejects tampered or mismatched payloads', () => {
      const provider = new JazzCashProvider(createConfig());

      const sign = (payload: Record<string, string>) => ({
        ...payload,
        pp_SecureHash: computeJazzCashSecureHash(payload, 'salt123456'),
      });

      expect(
        provider.verifyCallback(
          sign({
            pp_MerchantID: 'MC00012345',
            pp_TxnRefNo: 'T1',
            pp_ResponseCode: '124',
            pp_ResponseMessage: 'Pending confirmation',
          }),
        ).status,
      ).toBe(NormalizedProviderStatus.PENDING);

      expect(
        provider.verifyCallback(
          sign({
            pp_MerchantID: 'MC00012345',
            pp_TxnRefNo: 'T1',
            pp_ResponseCode: '125',
            pp_ResponseMessage: 'Transaction expired',
          }),
        ).status,
      ).toBe(NormalizedProviderStatus.EXPIRED);

      expect(
        provider.verifyCallback(
          sign({
            pp_MerchantID: 'MC00012345',
            pp_TxnRefNo: 'T1',
            pp_ResponseCode: '157',
            pp_ResponseMessage: 'Insufficient balance',
          }),
        ).status,
      ).toBe(NormalizedProviderStatus.FAILED);

      expect(() =>
        provider.verifyCallback({
          pp_MerchantID: 'MC00012345',
          pp_TxnRefNo: 'T1',
          pp_ResponseCode: '000',
          pp_SecureHash: 'F'.repeat(64),
        }),
      ).toThrow(/signature/i);

      expect(() =>
        provider.verifyCallback(
          sign({
            pp_MerchantID: 'WRONG_MERCHANT',
            pp_TxnRefNo: 'T1',
            pp_ResponseCode: '000',
          }),
        ),
      ).toThrow(/merchant/i);

      expect(() =>
        provider.verifyCallback(
          sign({
            pp_TxnRefNo: 'T1',
            pp_ResponseCode: '000',
          }),
        ),
      ).toThrow(/merchant/i);

      expect(() =>
        provider.verifyCallback(
          sign({
            pp_MerchantID: '   ',
            pp_TxnRefNo: 'T1',
            pp_ResponseCode: '000',
          }),
        ),
      ).toThrow(/merchant/i);
    });
  });

  describe('getStatus inquiry', () => {
    it('handles completed, pending, not found, tampered signature, and HTTP/network failures', async () => {
      const provider = new JazzCashProvider(createConfig());
      const lookup = {
        merchantRef: 'T20261220INQ01',
        providerRef: null,
        amountPaisa: 100000,
        currency: 'PKR',
      };

      const sign = (payload: Record<string, string>) => ({
        ...payload,
        pp_SecureHash: computeJazzCashSecureHash(payload, 'salt123456'),
      });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify(
            sign({
              pp_ResponseCode: '000',
              pp_PaymentResponseCode: '121',
              pp_Status: 'Completed',
              pp_TxnRefNo: 'T20261220INQ01',
              pp_Amount: '100000',
              pp_RetrievalReferenceNo: 'INQ-REF-1',
            }),
          ),
          { status: 200 },
        ),
      );
      const okRes = await provider.getStatus(lookup);
      expect(okRes.status).toBe(NormalizedProviderStatus.SUCCESSFUL);
      expect(okRes.providerReference).toBe('INQ-REF-1');

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify(
            sign({
              pp_ResponseCode: '000',
              pp_PaymentResponseCode: '124',
              pp_Status: 'Pending',
              pp_TxnRefNo: 'T20261220INQ01',
            }),
          ),
          { status: 200 },
        ),
      );
      expect((await provider.getStatus(lookup)).status).toBe(
        NormalizedProviderStatus.PENDING,
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify(
            sign({
              pp_ResponseCode: '999',
              pp_ResponseMessage: 'Transaction Not Found',
            }),
          ),
          { status: 200 },
        ),
      );
      expect((await provider.getStatus(lookup)).status).toBe(
        NormalizedProviderStatus.NOT_FOUND,
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            pp_ResponseCode: '000',
            pp_PaymentResponseCode: '121',
            pp_SecureHash: 'A'.repeat(64),
          }),
          { status: 200 },
        ),
      );
      expect((await provider.getStatus(lookup)).status).toBe(
        NormalizedProviderStatus.UNKNOWN,
      );

      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('timeout'));
      expect((await provider.getStatus(lookup)).status).toBe(
        NormalizedProviderStatus.UNKNOWN,
      );
    });
  });
});
