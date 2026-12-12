export function formatEnumFallback(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return 'Unknown';
  return cleaned
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function lookupLabel(map: Record<string, string>, value: string | null | undefined): string {
  if (!value) return 'Unknown';
  return map[value] ?? formatEnumFallback(value);
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: 'Pending Payment',
  PAID: 'Paid',
  EXPIRED: 'Expired',
  REVIEW_REQUIRED: 'Under Review',
  REFUND_PENDING: 'Refund Pending',
  REFUNDED: 'Refunded',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  INITIATED: 'Initiated',
  PENDING: 'Pending',
  SUCCESSFUL: 'Confirmed',
  FAILED: 'Failed',
  EXPIRED: 'Expired',
};

const PAYMENT_PROVIDER_LABELS: Record<string, string> = {
  MOCK: 'Mock Gateway',
  JAZZCASH: 'JazzCash',
};

const REVIEW_REASON_LABELS: Record<string, string> = {
  LATE_PAYMENT: 'Late Payment',
  OUT_OF_STOCK: 'Sold Out During Payment',
  AMOUNT_MISMATCH: 'Amount Mismatch',
  EVENT_CANCELLED: 'Event Cancelled',
  PENDING_TIMEOUT: 'Verification Timed Out',
};

const TICKET_STATUS_LABELS: Record<string, string> = {
  ISSUED: 'Active Pass',
  CHECKED_IN: 'Checked In',
  VOIDED: 'Voided',
};

const CONVERSATION_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
};

const SCANNER_ASSIGNMENT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  REVOKED: 'Revoked',
};

const ORGANIZATION_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
};

const ORGANIZATION_ROLE_LABELS: Record<string, string> = {
  ORG_ADMIN: 'Organization Admin',
};

const USER_STATUS_LABELS: Record<string, string> = {
  PENDING_VERIFICATION: 'Pending Verification',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
};

const SENDER_ROLE_LABELS: Record<string, string> = {
  CUSTOMER: 'Customer',
  ORG_ADMIN: 'Organizer',
};

const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  TICKET_PURCHASED: 'Ticket Purchased',
  PAYMENT_FAILED: 'Payment Failed',
  EVENT_UPDATED: 'Event Updated',
  EVENT_CANCELLED: 'Event Cancelled',
  SCANNER_ASSIGNED: 'Scanner Assigned',
  ORDER_REVIEW_REQUIRED: 'Order Under Review',
  REVIEW_TICKETS_ISSUED: 'Tickets Issued',
  REVIEW_REFUND_STARTED: 'Refund Started',
  REVIEW_REFUNDED: 'Order Refunded',
};

const CHECKIN_SCAN_RESULT_LABELS: Record<string, string> = {
  VALID: 'Valid Pass',
  ALREADY_USED: 'Already Used',
  INVALID: 'Invalid QR',
  WRONG_EVENT: 'Wrong Event',
  NOT_ELIGIBLE: 'Not Eligible',
  NOT_ASSIGNED: 'Not Assigned',
};

export const formatOrderStatus = (value: string): string =>
  lookupLabel(ORDER_STATUS_LABELS, value);

export const formatPaymentStatus = (value: string | null | undefined): string =>
  value ? lookupLabel(PAYMENT_STATUS_LABELS, value) : 'Not Started';

export const formatPaymentProvider = (value: string): string =>
  lookupLabel(PAYMENT_PROVIDER_LABELS, value);

export const formatReviewReason = (value: string): string =>
  lookupLabel(REVIEW_REASON_LABELS, value);

export const formatTicketStatus = (value: string): string =>
  lookupLabel(TICKET_STATUS_LABELS, value);

export const formatConversationStatus = (value: string): string =>
  lookupLabel(CONVERSATION_STATUS_LABELS, value);

export const formatScannerAssignmentStatus = (value: string): string =>
  lookupLabel(SCANNER_ASSIGNMENT_STATUS_LABELS, value);

export const formatOrganizationStatus = (value: string): string =>
  lookupLabel(ORGANIZATION_STATUS_LABELS, value);

export const formatOrganizationRole = (value: string): string =>
  lookupLabel(ORGANIZATION_ROLE_LABELS, value);

export const formatUserStatus = (value: string): string =>
  lookupLabel(USER_STATUS_LABELS, value);

export const formatSenderRole = (value: string): string =>
  lookupLabel(SENDER_ROLE_LABELS, value);

export const formatNotificationType = (value: string): string =>
  lookupLabel(NOTIFICATION_TYPE_LABELS, value);

export const formatCheckinScanResult = (value: string): string =>
  lookupLabel(CHECKIN_SCAN_RESULT_LABELS, value);
