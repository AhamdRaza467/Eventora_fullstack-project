export const OrderStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  PAID: 'PAID',
  EXPIRED: 'EXPIRED',
  REVIEW_REQUIRED: 'REVIEW_REQUIRED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
} as const;

export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const ReviewReason = {
  LATE_PAYMENT: 'LATE_PAYMENT',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
  EVENT_CANCELLED: 'EVENT_CANCELLED',
  PENDING_TIMEOUT: 'PENDING_TIMEOUT',
  AMOUNT_MISMATCH: 'AMOUNT_MISMATCH',
} as const;

export type ReviewReason = (typeof ReviewReason)[keyof typeof ReviewReason];

export const PaymentStatus = {
  INITIATED: 'INITIATED',
  PENDING: 'PENDING',
  SUCCESSFUL: 'SUCCESSFUL',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
} as const;

export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const MAX_ORDER_QUANTITY = 10;
export const ORDER_EXPIRY_MINUTES = 15;
