export const NotificationType = {
  TICKET_PURCHASED: 'TICKET_PURCHASED',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  EVENT_UPDATED: 'EVENT_UPDATED',
  EVENT_CANCELLED: 'EVENT_CANCELLED',
  SCANNER_ASSIGNED: 'SCANNER_ASSIGNED',
  ORDER_REVIEW_REQUIRED: 'ORDER_REVIEW_REQUIRED',
  REVIEW_TICKETS_ISSUED: 'REVIEW_TICKETS_ISSUED',
  REVIEW_REFUND_STARTED: 'REVIEW_REFUND_STARTED',
  REVIEW_REFUNDED: 'REVIEW_REFUNDED',
} as const;

export type NotificationType =
  (typeof NotificationType)[keyof typeof NotificationType];

export const NotificationRefType = {
  ORDER: 'ORDER',
  EVENT: 'EVENT',
  CONVERSATION: 'CONVERSATION',
} as const;

export type NotificationRefType =
  (typeof NotificationRefType)[keyof typeof NotificationRefType];
