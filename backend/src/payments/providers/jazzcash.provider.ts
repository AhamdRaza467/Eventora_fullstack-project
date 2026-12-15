import crypto from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import {
  NormalizedProviderStatus,
  PaymentProviderCode,
} from '../payments.enums.js';
import type {
  InitiatePaymentContext,
  NormalizedProviderResult,
  PaymentProvider,
  PaymentRedirectData,
  ProviderPaymentLookup,
} from './payment-provider.interface.js';

const PKT_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const INQUIRY_TIMEOUT_MS = 8_000;

export function formatPktTimestamp(isoOrDate: string | Date): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date for PKT timestamp formatting.');
  }
  const parts = PKT_FORMATTER.formatToParts(date);
  const byType = new Map<string, string>();
  for (const part of parts) {
    byType.set(part.type, part.value);
  }
  const year = byType.get('year') ?? '1970';
  const month = byType.get('month') ?? '01';
  const day = byType.get('day') ?? '01';
  const hourRaw = byType.get('hour') ?? '00';
  const hour = hourRaw === '24' ? '00' : hourRaw;
  const minute = byType.get('minute') ?? '00';
  const second = byType.get('second') ?? '00';
  return `${year}${month}${day}${hour}${minute}${second}`;
}

export function parsePktTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const [, yyyy, mm, dd, hh, mi, ss] = match;
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+05:00`;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function coerceHashValue(val: unknown): string | null {
  if (typeof val === 'string') {
    return val === '' ? null : val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return null;
}

/**
 * Computes JazzCash Hosted Checkout / Inquiry HMAC-SHA256 SecureHash:
 * sort non-empty `pp_` fields (excluding `pp_SecureHash`) ascending by key,
 * join values with `&`, prepend `IntegritySalt&`, and compute uppercase hex HMAC-SHA256.
 */
export function computeJazzCashSecureHash(
  fields: Record<string, unknown>,
  integritySalt: string,
): string {
  const values = Object.keys(fields)
    .filter((key) => key.startsWith('pp_') && key !== 'pp_SecureHash')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => coerceHashValue(fields[key]))
    .filter((val): val is string => val !== null);

  const hashInput = [integritySalt, ...values].join('&');

  return crypto
    .createHmac('sha256', integritySalt)
    .update(hashInput, 'utf8')
    .digest('hex')
    .toUpperCase();
}

export function verifyJazzCashSecureHash(
  fields: Record<string, unknown>,
  integritySalt: string,
): boolean {
  const providedRaw = fields.pp_SecureHash;
  if (typeof providedRaw !== 'string') {
    return false;
  }
  const providedHex = providedRaw.trim().toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(providedHex)) {
    return false;
  }

  const expectedHex = computeJazzCashSecureHash(fields, integritySalt);
  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(providedHex, 'utf8');
  return (
    expectedBuf.length === providedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, providedBuf)
  );
}

export function mapJazzCashResponseStatus(params: {
  responseCode: string;
  paymentResponseCode?: string;
  statusText?: string;
  responseMessage?: string;
  isInquiry: boolean;
}): NormalizedProviderStatus {
  const code = params.responseCode.trim();
  const payCode = params.paymentResponseCode?.trim() ?? '';
  const statusLower = params.statusText?.trim().toLowerCase() ?? '';
  const msgLower = params.responseMessage?.trim().toLowerCase() ?? '';

  if (params.isInquiry) {
    if (code === '000') {
      if (payCode === '121' || statusLower === 'completed') {
        return NormalizedProviderStatus.SUCCESSFUL;
      }
      if (payCode === '124' || statusLower === 'pending') {
        return NormalizedProviderStatus.PENDING;
      }
      if (payCode === '125' || msgLower.includes('expir')) {
        return NormalizedProviderStatus.EXPIRED;
      }
      if (msgLower.includes('not found') || msgLower.includes('invalid txn')) {
        return NormalizedProviderStatus.NOT_FOUND;
      }
      if (payCode && payCode !== '121') {
        return NormalizedProviderStatus.FAILED;
      }
      return NormalizedProviderStatus.PENDING;
    }

    if (msgLower.includes('not found') || code === '999') {
      return NormalizedProviderStatus.NOT_FOUND;
    }
    return NormalizedProviderStatus.UNKNOWN;
  }

  // ReturnURL / IPN callback status codes
  if (code === '000' || code === '121') {
    return NormalizedProviderStatus.SUCCESSFUL;
  }
  if (code === '124' || statusLower === 'pending') {
    return NormalizedProviderStatus.PENDING;
  }
  if (code === '125' || msgLower.includes('expir')) {
    return NormalizedProviderStatus.EXPIRED;
  }
  return NormalizedProviderStatus.FAILED;
}

function readOptionalString(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return '';
}

@Injectable()
export class JazzCashProvider implements PaymentProvider {
  readonly code = PaymentProviderCode.JAZZCASH;
  private readonly logger = new Logger(JazzCashProvider.name);

  private readonly merchantId: string;
  private readonly password: string;
  private readonly integritySalt: string;
  private readonly returnUrl: string;
  private readonly checkoutUrl: string;
  private readonly inquiryUrl: string;
  private readonly version: string;

  constructor(private readonly configService: ConfigService) {
    this.merchantId = this.configService
      .get<string>('payment.jazzcashMerchantId', '')
      .trim();
    this.password = this.configService
      .get<string>('payment.jazzcashPassword', '')
      .trim();
    this.integritySalt = this.configService
      .get<string>('payment.jazzcashIntegritySalt', '')
      .trim();
    this.returnUrl = this.configService
      .get<string>('payment.jazzcashReturnUrl', '')
      .trim();
    this.checkoutUrl = this.configService
      .get<string>(
        'payment.jazzcashCheckoutUrl',
        'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionizer/DoTransaction',
      )
      .trim();
    this.inquiryUrl = this.configService
      .get<string>(
        'payment.jazzcashInquiryUrl',
        'https://sandbox.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire',
      )
      .trim();
    this.version = this.configService
      .get<string>('payment.jazzcashVersion', '1.1')
      .trim();
  }

  isConfigured(): boolean {
    return Boolean(
      this.merchantId &&
        this.password &&
        this.integritySalt &&
        this.returnUrl &&
        this.checkoutUrl &&
        this.inquiryUrl,
    );
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        'JazzCash gateway credentials are not configured.',
      );
    }
  }

  async initiate(
    context: InitiatePaymentContext,
  ): Promise<PaymentRedirectData> {
    this.assertConfigured();

    const txnDateTime = formatPktTimestamp(new Date());
    const txnExpiryDateTime = formatPktTimestamp(context.expiresAt);
    const description = context.eventTitle
      .replace(/[^A-Za-z0-9 .,_-]/g, ' ')
      .trim()
      .slice(0, 100) || 'Eventora Ticket Order';
    const billReference = context.orderId.replace(/-/g, '').slice(0, 20);

    const fields: Record<string, string> = {
      pp_Version: this.version,
      pp_TxnType: '',
      pp_Language: 'EN',
      pp_MerchantID: this.merchantId,
      pp_SubMerchantID: '',
      pp_Password: this.password,
      pp_BankID: '',
      pp_ProductID: '',
      pp_TxnRefNo: context.merchantRef,
      pp_Amount: String(context.amountPaisa),
      pp_TxnCurrency: context.currency,
      pp_TxnDateTime: txnDateTime,
      pp_BillReference: billReference,
      pp_Description: description,
      pp_TxnExpiryDateTime: txnExpiryDateTime,
      pp_ReturnURL: this.returnUrl,
      ppmpf_1: context.orderId,
    };

    fields.pp_SecureHash = computeJazzCashSecureHash(
      fields,
      this.integritySalt,
    );

    return {
      method: 'POST',
      url: this.checkoutUrl,
      fields,
    };
  }

  verifyCallback(payload: unknown): NormalizedProviderResult {
    this.assertConfigured();

    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Invalid JazzCash callback payload.',
      );
    }

    const raw = payload as Record<string, unknown>;
    if (Object.keys(raw).length > 60) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'JazzCash callback payload exceeds field limit.',
      );
    }

    const payloadMerchantId = readOptionalString(raw.pp_MerchantID);
    if (!payloadMerchantId || payloadMerchantId !== this.merchantId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Missing or mismatched JazzCash merchant ID.',
      );
    }

    if (!verifyJazzCashSecureHash(raw, this.integritySalt)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Invalid JazzCash callback signature.',
      );
    }

    const merchantReference = readOptionalString(raw.pp_TxnRefNo);
    const responseCode = readOptionalString(raw.pp_ResponseCode);
    if (!merchantReference || !responseCode) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Missing JazzCash transaction reference or response code.',
      );
    }

    const parsedAmount = Number.parseInt(readOptionalString(raw.pp_Amount), 10);
    const amountPaisa =
      Number.isInteger(parsedAmount) && parsedAmount > 0
        ? parsedAmount
        : undefined;
    const rawCurrency = readOptionalString(raw.pp_TxnCurrency);
    const currency = rawCurrency === 'PKR' ? 'PKR' : undefined;

    const status = mapJazzCashResponseStatus({
      responseCode,
      paymentResponseCode: readOptionalString(raw.pp_PaymentResponseCode),
      statusText: readOptionalString(raw.pp_Status),
      responseMessage: readOptionalString(raw.pp_ResponseMessage),
      isInquiry: false,
    });

    const retrievalRef =
      readOptionalString(raw.pp_RetrievalReferenceNo) ||
      readOptionalString(raw.pp_AuthCode) ||
      null;
    const providerMessage =
      readOptionalString(raw.pp_PaymentResponseMessage) ||
      readOptionalString(raw.pp_ResponseMessage) ||
      null;

    return {
      status,
      merchantReference,
      providerReference: retrievalRef,
      ...(amountPaisa !== undefined ? { amountPaisa } : {}),
      ...(currency !== undefined ? { currency } : {}),
      providerPaidAt: parsePktTimestamp(raw.pp_TxnDateTime),
      providerMessage: providerMessage ? providerMessage.slice(0, 255) : null,
      rawPayload: raw,
    };
  }

  async getStatus(
    lookup: ProviderPaymentLookup,
  ): Promise<NormalizedProviderResult> {
    if (!this.isConfigured()) {
      return {
        status: NormalizedProviderStatus.UNKNOWN,
        merchantReference: lookup.merchantRef,
        providerMessage: 'JazzCash credentials are not configured.',
      };
    }

    const body: Record<string, string> = {
      pp_MerchantID: this.merchantId,
      pp_Password: this.password,
      pp_TxnRefNo: lookup.merchantRef,
    };
    body.pp_SecureHash = computeJazzCashSecureHash(body, this.integritySalt);

    try {
      const response = await fetch(this.inquiryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(INQUIRY_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          status: NormalizedProviderStatus.UNKNOWN,
          merchantReference: lookup.merchantRef,
          providerMessage: `JazzCash inquiry returned HTTP ${response.status}.`,
        };
      }

      const raw = (await response.json()) as Record<string, unknown>;
      if (
        typeof raw !== 'object' ||
        raw === null ||
        Array.isArray(raw)
      ) {
        return {
          status: NormalizedProviderStatus.UNKNOWN,
          merchantReference: lookup.merchantRef,
        };
      }

      if (
        typeof raw.pp_SecureHash === 'string' &&
        raw.pp_SecureHash.trim() !== '' &&
        !verifyJazzCashSecureHash(raw, this.integritySalt)
      ) {
        this.logger.warn(
          `JazzCash inquiry signature verification failed for ${lookup.merchantRef}`,
        );
        return {
          status: NormalizedProviderStatus.UNKNOWN,
          merchantReference: lookup.merchantRef,
          providerMessage: 'JazzCash inquiry response failed signature verification.',
        };
      }

      const responseCode = readOptionalString(raw.pp_ResponseCode);
      const paymentResponseCode = readOptionalString(raw.pp_PaymentResponseCode);
      const statusText = readOptionalString(raw.pp_Status);
      const responseMessage =
        readOptionalString(raw.pp_PaymentResponseMessage) ||
        readOptionalString(raw.pp_ResponseMessage);

      const status = mapJazzCashResponseStatus({
        responseCode,
        paymentResponseCode,
        statusText,
        responseMessage,
        isInquiry: true,
      });

      const responseRef = readOptionalString(raw.pp_TxnRefNo) || lookup.merchantRef;
      const parsedAmount = Number.parseInt(readOptionalString(raw.pp_Amount), 10);

      return {
        status,
        merchantReference: responseRef,
        providerReference:
          readOptionalString(raw.pp_RetrievalReferenceNo) ||
          readOptionalString(raw.pp_AuthCode) ||
          lookup.providerRef,
        ...(Number.isInteger(parsedAmount) && parsedAmount > 0
          ? { amountPaisa: parsedAmount }
          : { amountPaisa: lookup.amountPaisa }),
        currency: 'PKR',
        providerPaidAt: parsePktTimestamp(raw.pp_TxnDateTime),
        providerMessage: responseMessage ? responseMessage.slice(0, 255) : null,
        rawPayload: raw,
      };
    } catch {
      return {
        status: NormalizedProviderStatus.UNKNOWN,
        merchantReference: lookup.merchantRef,
        providerMessage: 'JazzCash status inquiry network error.',
      };
    }
  }
}
