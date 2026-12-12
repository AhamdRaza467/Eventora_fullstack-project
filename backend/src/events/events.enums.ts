export const EventCategory = {
  TECHNOLOGY: 'TECHNOLOGY',
  SEMINAR: 'SEMINAR',
  SPORTS: 'SPORTS',
  CONCERT: 'CONCERT',
  COMPETITION: 'COMPETITION',
} as const;

export type EventCategory = (typeof EventCategory)[keyof typeof EventCategory];

export const EventStatus = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  CANCELLED: 'CANCELLED',
} as const;

export type EventStatus = (typeof EventStatus)[keyof typeof EventStatus];

export const PublishFailureReason = {
  NO_TICKET_TYPES: 'NO_TICKET_TYPES',
  START_IN_PAST: 'START_IN_PAST',
  CAPACITY_EXCEEDED: 'CAPACITY_EXCEEDED',
} as const;

export type PublishFailureReason =
  (typeof PublishFailureReason)[keyof typeof PublishFailureReason];

export const EVENT_COVER_URL_REGEX = /^https:\/\/[^\s]+$/;
export const ISO8601_WITH_TZ_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
export const MAX_EVENT_CAPACITY = 5000;
export const MAX_TICKET_PRICE_PAISA = 100_000_000;
