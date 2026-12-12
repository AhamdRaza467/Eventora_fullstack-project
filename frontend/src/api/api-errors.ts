import axios from 'axios';
import type { ApiErrorResponse } from '../types/api';

export interface ParsedApiError {
  statusCode?: number;
  code?: string;
  message: string;
  fieldErrors: Record<string, string[]>;
  details?: Record<string, unknown>;
  retryAfterSeconds?: number;
}

const DEFAULT_ERROR_MESSAGES: Record<string, string> = {
  INVALID_OTP:
    'That verification code has expired, is incorrect, or has already been used. Request a new 6-digit code to continue.',
  INVALID_CREDENTIALS: 'Invalid email address or password.',
  INVALID_REFRESH_TOKEN:
    'Your session timed out for security. Sign in again to continue.',
  EMAIL_NOT_VERIFIED:
    'Please verify your email address with the 6-digit code before signing in.',
  ACCOUNT_NOT_ACTIVE:
    'This account is currently restricted. Contact platform support for assistance.',
  EMAIL_TAKEN: 'An account with this email address already exists.',
  ORIGIN_NOT_ALLOWED:
    'This request origin is not permitted for session refresh.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  SLUG_TAKEN: 'This URL slug is already taken. Choose another slug.',
  ORGANIZATION_NOT_FOUND:
    'Organization not found or outside your permissions.',
  USER_NOT_FOUND: 'No active registered user was found with that email address.',
  ORGANIZATION_SUSPENDED:
    'This organization is currently suspended. Publishing, editing, and ticket changes are blocked.',
  EVENT_NOT_FOUND: 'Event not found or unavailable.',
  EVENT_NOT_AVAILABLE: 'This event is not currently available.',
  FIELD_NOT_EDITABLE:
    'Some fields cannot be changed while the event is published.',
  PUBLISH_PRECONDITION_FAILED:
    'This event is not ready to publish yet. Resolve all listed checks below.',
  EVENT_HAS_TICKET_TYPES:
    'Delete all ticket types before deleting this draft event.',
  CAPACITY_EXCEEDED:
    'Total ticket type quantities exceed the event capacity.',
  TICKET_TYPE_NOT_FOUND: 'Ticket type not found.',
  DUPLICATE_TICKET_TYPE:
    'A ticket type with this name already exists for this event.',
  QUANTITY_BELOW_SOLD:
    'Ticket type quantity cannot be lower than tickets already sold.',
  TICKET_TYPE_IN_USE:
    'This ticket type already has sales or orders and cannot be deleted.',
  LAST_TICKET_TYPE:
    'A published event must keep at least one ticket type.',
  SALES_NOT_OPEN: 'Ticket sales are not open for this tier right now.',
  OUT_OF_STOCK: 'Not enough tickets remain for the quantity you requested.',
  ORDER_NOT_FOUND: 'Order not found.',
  PAYMENT_STILL_PENDING:
    'You have an unresolved payment for this event. Resolve or view that order before creating a new one.',
  ORDER_EXPIRED: 'This order has expired. Start a new checkout to try again.',
  ORDER_NOT_PAYABLE: 'This order can no longer start a payment.',
  PAYMENT_ALREADY_STARTED:
    'A payment has already been started for this order.',
  ORDER_NOT_REVIEW_REQUIRED: 'This action requires the order to be in REVIEW_REQUIRED status.',
  PAYMENT_NOT_SUCCESSFUL:
    'This action requires a verified SUCCESSFUL payment.',
  PAYMENT_PROVIDER_UNAVAILABLE:
    'The payment provider could not be reached. No final state was inferred; please check again shortly.',
  TICKET_NOT_FOUND: 'Ticket not found.',
  ASSIGNMENT_NOT_FOUND: 'Scanner assignment not found.',
  ALREADY_ASSIGNED:
    'This user already has an active scanner assignment for this event.',
  CONVERSATION_NOT_FOUND: 'Support conversation not found.',
  CONVERSATION_ALREADY_ACTIVE:
    'You already have an active support conversation for this topic.',
  NOTIFICATION_NOT_FOUND: 'Notification not found.',
  INVALID_TRANSITION: 'This action is not allowed in the current state.',
  RATE_LIMITED: 'Too many attempts. Please wait a moment before trying again.',
  SERVICE_BUSY: 'Eventora is temporarily busy. Please try again in a moment.',
};

function parseFieldErrors(
  details: Record<string, unknown> | undefined,
): Record<string, string[]> {
  if (!details || typeof details.fields !== 'object' || details.fields === null) {
    return {};
  }
  const result: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(
    details.fields as Record<string, unknown>,
  )) {
    if (Array.isArray(messages)) {
      const valid = messages.filter((m): m is string => typeof m === 'string');
      if (valid.length > 0) {
        result[field] = valid;
      }
    }
  }
  return result;
}

export function parseApiError(error: unknown): ParsedApiError {
  if (!axios.isAxiosError<ApiErrorResponse>(error)) {
    return {
      message: 'An unexpected error occurred. Please try again.',
      fieldErrors: {},
    };
  }

  if (!error.response) {
    return {
      message: 'Unable to reach Eventora. Check your connection and try again.',
      fieldErrors: {},
    };
  }

  const { status, data, headers } = error.response;
  const code = typeof data?.error === 'string' ? data.error : undefined;
  const fieldErrors = parseFieldErrors(data?.details);
  const retryHeader = headers?.['retry-after'];
  const retryAfterSeconds =
    typeof retryHeader === 'string' && /^\d+$/.test(retryHeader)
      ? Number.parseInt(retryHeader, 10)
      : undefined;

  let message =
    (code ? DEFAULT_ERROR_MESSAGES[code] : undefined) ||
    (typeof data?.message === 'string' && data.message.trim().length > 0
      ? data.message
      : 'Request failed. Please review your details and try again.');

  if (code === 'RATE_LIMITED' && retryAfterSeconds) {
    message = `Too many attempts. Please wait ${retryAfterSeconds} seconds before trying again.`;
  }

  return {
    statusCode: status,
    code,
    message,
    fieldErrors,
    details: data?.details,
    retryAfterSeconds,
  };
}
