import type {
  EventCategory,
  EventStatus,
  PublishFailureReason,
} from './events.types';

export const EVENT_CATEGORIES: EventCategory[] = [
  'TECHNOLOGY',
  'SEMINAR',
  'SPORTS',
  'CONCERT',
  'COMPETITION',
];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  TECHNOLOGY: 'Technology',
  SEMINAR: 'Seminar',
  SPORTS: 'Sports',
  CONCERT: 'Concert',
  COMPETITION: 'Competition',
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  CANCELLED: 'Cancelled',
};

export const PUBLISH_FAILURE_LABELS: Record<PublishFailureReason, string> = {
  NO_TICKET_TYPES: 'Add at least one ticket type before publishing.',
  START_IN_PAST: 'Event start time must be in the future.',
  CAPACITY_EXCEEDED:
    'Sum of ticket type quantities cannot exceed event capacity.',
};

export function formatPricePkr(pricePaisa: number): string {
  const pkr = pricePaisa / 100;
  const hasDecimals = pricePaisa % 100 !== 0;
  return `PKR ${pkr.toLocaleString('en-PK', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatEventDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatEventDateRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const sameDay =
    start.toLocaleDateString('en-PK', { timeZone: 'Asia/Karachi' }) ===
    end.toLocaleDateString('en-PK', { timeZone: 'Asia/Karachi' });

  if (sameDay) {
    const dayStr = start.toLocaleDateString('en-PK', {
      timeZone: 'Asia/Karachi',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const startTime = start.toLocaleTimeString('en-PK', {
      timeZone: 'Asia/Karachi',
      hour: 'numeric',
      minute: '2-digit',
    });
    const endTime = end.toLocaleTimeString('en-PK', {
      timeZone: 'Asia/Karachi',
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${dayStr} · ${startTime} – ${endTime}`;
  }

  return `${formatEventDateTime(startIso)} – ${formatEventDateTime(endIso)}`;
}

export function isoToLocalInputValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localInputValueToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function formatPublishPreconditionMessage(
  details?: Record<string, unknown>,
): string | null {
  const reasons = details?.reasons;
  if (!Array.isArray(reasons) || reasons.length === 0) {
    return null;
  }
  const readable = reasons
    .map((r) =>
      typeof r === 'string' && r in PUBLISH_FAILURE_LABELS
        ? PUBLISH_FAILURE_LABELS[r as PublishFailureReason]
        : String(r),
    )
    .filter(Boolean);
  return readable.join(' ');
}
