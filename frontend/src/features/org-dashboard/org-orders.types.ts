import type { OrderStatus, PaymentStatus } from '../orders/orders.types';

export type ReviewReason =
  | 'LATE_PAYMENT'
  | 'OUT_OF_STOCK'
  | 'EVENT_CANCELLED'
  | 'PENDING_TIMEOUT'
  | 'AMOUNT_MISMATCH';

export interface OrgOrderView {
  id: string;
  status: OrderStatus;
  reviewReason: ReviewReason | null;
  reviewRequiredAt: string | null;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  purchaser: {
    id: string;
    name: string;
  };
  event: {
    id: string;
    title: string;
  };
  ticketType: {
    id: string;
    name: string;
  };
  quantity: number;
  totalAmountPaisa: number;
  currency: 'PKR';
  payment: {
    status: PaymentStatus;
    amountPaisa: number;
    merchantReference: string;
    providerReference: string | null;
    providerMessage: string | null;
  } | null;
  refund: {
    startedAt: string;
    refundReference: string | null;
    note: string | null;
    resolvedAt: string | null;
    resolvedBy: { id: string; name: string } | null;
  } | null;
}
