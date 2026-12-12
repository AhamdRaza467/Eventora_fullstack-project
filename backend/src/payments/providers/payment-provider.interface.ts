import type {
  NormalizedProviderStatus,
  PaymentProviderCode,
} from '../payments.enums.js';

export interface InitiatePaymentContext {
  orderId: string;
  paymentId: string;
  eventTitle: string;
  merchantRef: string;
  amountPaisa: number;
  currency: 'PKR';
  expiresAt: string;
}

export interface PaymentRedirectData {
  method: 'GET' | 'POST';
  url: string;
  fields: Record<string, string>;
}

export interface NormalizedProviderResult {
  status: NormalizedProviderStatus;
  merchantReference: string;
  providerReference?: string | null;
  amountPaisa?: number;
  currency?: 'PKR';
  providerPaidAt?: string | null;
  providerMessage?: string | null;
  rawPayload?: Record<string, unknown> | null;
}

export interface ProviderPaymentLookup {
  paymentId: string;
  orderId: string;
  merchantRef: string;
  providerRef: string | null;
  amountPaisa: number;
  currency: 'PKR';
}

export interface PaymentProvider {
  readonly code: PaymentProviderCode;
  initiate(context: InitiatePaymentContext): Promise<PaymentRedirectData>;
  verifyCallback(payload: unknown): NormalizedProviderResult;
  getStatus(lookup: ProviderPaymentLookup): Promise<NormalizedProviderResult>;
}
