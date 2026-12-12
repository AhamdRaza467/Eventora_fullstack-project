export type NotificationType =
  | 'TICKET_PURCHASED'
  | 'PAYMENT_FAILED'
  | 'EVENT_UPDATED'
  | 'EVENT_CANCELLED'
  | 'SCANNER_ASSIGNED'
  | 'ORDER_REVIEW_REQUIRED'
  | 'REVIEW_TICKETS_ISSUED'
  | 'REVIEW_REFUND_STARTED'
  | 'REVIEW_REFUNDED';

export type NotificationRefType = 'ORDER' | 'EVENT' | 'CONVERSATION';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  refType: NotificationRefType | null;
  refId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountResponse {
  unreadCount: number;
}

export interface MarkAllReadResponse {
  updatedCount: number;
}
