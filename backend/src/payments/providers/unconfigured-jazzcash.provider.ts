import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { PaymentProviderCode } from '../payments.enums.js';
import type {
  InitiatePaymentContext,
  NormalizedProviderResult,
  PaymentProvider,
  PaymentRedirectData,
  ProviderPaymentLookup,
} from './payment-provider.interface.js';

/**
 * Fail-closed placeholder when PAYMENT_PROVIDER=jazzcash is selected before
 * official JazzCash V1-V8 sandbox documentation and credentials are verified.
 */
@Injectable()
export class UnconfiguredJazzCashProvider implements PaymentProvider {
  readonly code = PaymentProviderCode.JAZZCASH;

  async initiate(
    _context: InitiatePaymentContext,
  ): Promise<PaymentRedirectData> {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
      'JazzCash sandbox adapter requires verified V1-V8 official documentation and credentials.',
    );
  }

  verifyCallback(_payload: unknown): NormalizedProviderResult {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
      'JazzCash callback verification is not enabled until V1-V8 are verified.',
    );
  }

  async getStatus(
    _lookup: ProviderPaymentLookup,
  ): Promise<NormalizedProviderResult> {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
      'JazzCash status inquiry is not enabled until V1-V8 are verified.',
    );
  }
}
