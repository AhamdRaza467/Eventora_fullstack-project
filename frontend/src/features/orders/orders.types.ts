import type { EventStatus } from '../events/events.types';
import type { TicketView } from '../tickets/tickets.types';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'EXPIRED'
  | 'REVIEW_REQUIRED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type PaymentStatus =
  | 'INITIATED'
  | 'PENDING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'EXPIRED';

export interface OrderEventSummary {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  venue: string;
  status: EventStatus;
}

export interface OrderTicketTypeSummary {
  id: string;
  name: string;
}

export interface OrderAttendeeView {
  seqNo: number;
  name: string;
}

export interface CustomerPaymentSummary {
  id: string;
  provider: string;
  status: PaymentStatus;
  amountPaisa: number;
  currency: 'PKR';
  merchantReference: string;
  providerReference: string | null;
}

interface CustomerOrderBase {
  id: string;
  status: OrderStatus;
  currency: 'PKR';
  event: OrderEventSummary;
  ticketType: OrderTicketTypeSummary;
  quantity: number;
  unitPricePaisa: number;
  totalAmountPaisa: number;
  expiresAt: string;
  paidAt: string | null;
  createdAt: string;
}

export interface CheckoutOrder extends CustomerOrderBase {
  attendees: OrderAttendeeView[];
  reused: boolean;
}

export interface OrderListItem extends CustomerOrderBase {
  paymentStatus: PaymentStatus | null;
}

export interface OrderDetail extends CustomerOrderBase {
  attendees: OrderAttendeeView[];
  payment: CustomerPaymentSummary | null;
  tickets: TicketView[];
}

export interface PayOrderResponse {
  paymentId: string;
  paymentStatus: PaymentStatus;
  orderId: string;
  redirect: {
    method: 'GET' | 'POST';
    url: string;
    fields: Record<string, string>;
  };
}

export interface CreateOrderPayload {
  eventId: string;
  ticketTypeId: string;
  quantity: number;
  attendees: Array<{ name: string }>;
}
