import axios from 'axios';
import type { ApiErrorResponse } from '../types/api';

export interface ParsedApiError {
  statusCode?: number;
  code?: string;
  message: string;
  fieldErrors: Record<string, string[]>;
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
    retryAfterSeconds,
  };
}
