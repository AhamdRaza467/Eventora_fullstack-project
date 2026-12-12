export const PaymentProviderCode = {
  MOCK: 'MOCK',
  JAZZCASH: 'JAZZCASH',
} as const;

export type PaymentProviderCode =
  (typeof PaymentProviderCode)[keyof typeof PaymentProviderCode];

export const NormalizedProviderStatus = {
  SUCCESSFUL: 'SUCCESSFUL',
  PENDING: 'PENDING',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
  NOT_FOUND: 'NOT_FOUND',
  UNKNOWN: 'UNKNOWN',
} as const;

export type NormalizedProviderStatus =
  (typeof NormalizedProviderStatus)[keyof typeof NormalizedProviderStatus];

export type ProviderResultSource =
  | 'CALLBACK'
  | 'BROWSER_RETURN'
  | 'POLL_STATUS_CHECK'
  | 'RECONCILIATION_JOB'
  | 'ORGANIZER_RECHECK';

export const PAYMENT_PROVIDER_TOKEN = Symbol('PAYMENT_PROVIDER_TOKEN');
