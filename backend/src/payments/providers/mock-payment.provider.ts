import crypto from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { MockCallbackDto } from '../dto/mock-callback.dto.js';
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

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly code = PaymentProviderCode.MOCK;
  private readonly signingKey: Buffer;
  private readonly simulatedStates = new Map<string, NormalizedProviderResult>();
  private nextInitiateFailure: Error | null = null;

  constructor(private readonly configService: ConfigService) {
    const baseSecret = this.configService.get<string>('auth.qrSecret', '');
    if (!baseSecret) {
      throw new Error('Missing QR_SECRET for MockPaymentProvider.');
    }
    this.signingKey = crypto
      .createHmac('sha256', baseSecret)
      .update('eventora-mock-payment-v1')
      .digest();
  }

  signPayload(
    merchantRef: string,
    amountPaisa: number,
    currency: string,
  ): string {
    return crypto
      .createHmac('sha256', this.signingKey)
      .update(`${merchantRef}:${amountPaisa}:${currency}`)
      .digest('base64url');
  }

  setSimulatedStatus(
    merchantRef: string,
    result: NormalizedProviderResult,
  ): void {
    this.simulatedStates.set(merchantRef, result);
  }

  failNextInitiateOnce(error = new Error('Mock payment gateway unavailable')): void {
    this.nextInitiateFailure = error;
  }

  clearSimulatedState(): void {
    this.simulatedStates.clear();
    this.nextInitiateFailure = null;
  }

  private assertNotProduction(): void {
    if (this.configService.get<string>('nodeEnv') === 'production') {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        'MockPaymentProvider is disabled in production.',
      );
    }
  }

  async initiate(
    context: InitiatePaymentContext,
  ): Promise<PaymentRedirectData> {
    this.assertNotProduction();
    if (this.nextInitiateFailure) {
      const err = this.nextInitiateFailure;
      this.nextInitiateFailure = null;
      throw err;
    }

    const sig = this.signPayload(
      context.merchantRef,
      context.amountPaisa,
      context.currency,
    );

    if (!this.simulatedStates.has(context.merchantRef)) {
      this.simulatedStates.set(context.merchantRef, {
        status: NormalizedProviderStatus.PENDING,
        merchantReference: context.merchantRef,
        providerReference: null,
        amountPaisa: context.amountPaisa,
        currency: context.currency,
        providerPaidAt: null,
        providerMessage: 'Awaiting mock payment completion.',
      });
    }

    return {
      method: 'GET',
      url: '/mock-pay',
      fields: {
        merchantRef: context.merchantRef,
        orderId: context.orderId,
        eventTitle: context.eventTitle,
        amountPaisa: String(context.amountPaisa),
        currency: context.currency,
        expiresAt: context.expiresAt,
        sig,
      },
    };
  }

  verifyCallback(payload: unknown): NormalizedProviderResult {
    this.assertNotProduction();
    const dto = payload as MockCallbackDto;
    const expectedSig = this.signPayload(
      dto.merchantRef,
      dto.amountPaisa,
      dto.currency,
    );

    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const providedBuf = Buffer.from(dto.sig ?? '', 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Invalid payment provider signature.',
      );
    }

    const providerPaidAt =
      dto.outcome === 'SUCCESSFUL'
        ? dto.providerPaidAt ?? new Date().toISOString()
        : null;
    const providerReference =
      dto.providerReference ??
      (dto.outcome === 'PENDING' ? null : `MOCK-${dto.merchantRef}`);

    const normalized: NormalizedProviderResult = {
      status: dto.outcome,
      merchantReference: dto.merchantRef,
      providerReference,
      amountPaisa: dto.amountPaisa,
      currency: dto.currency as 'PKR',
      providerPaidAt,
      providerMessage: dto.providerMessage ?? `Mock provider outcome: ${dto.outcome}`,
      rawPayload: {
        merchantRef: dto.merchantRef,
        outcome: dto.outcome,
        amountPaisa: dto.amountPaisa,
        currency: dto.currency,
        providerReference,
        providerPaidAt,
      },
    };

    this.simulatedStates.set(dto.merchantRef, normalized);
    return normalized;
  }

  async getStatus(
    lookup: ProviderPaymentLookup,
  ): Promise<NormalizedProviderResult> {
    return (
      this.simulatedStates.get(lookup.merchantRef) ?? {
        status: NormalizedProviderStatus.PENDING,
        merchantReference: lookup.merchantRef,
        providerReference: lookup.providerRef,
        amountPaisa: lookup.amountPaisa,
        currency: lookup.currency,
        providerPaidAt: null,
        providerMessage: 'Payment pending at MockProvider.',
      }
    );
  }
}
