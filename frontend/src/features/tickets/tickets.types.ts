import type { EventStatus } from '../events/events.types';

export type TicketStatus = 'ISSUED' | 'CHECKED_IN' | 'VOIDED';

export interface TicketView {
  id: string;
  orderId: string;
  eventId: string;
  eventTitle: string;
  eventStartTime: string;
  eventEndTime: string;
  venue: string;
  eventStatus: EventStatus;
  ticketTypeName: string;
  attendeeName: string;
  status: TicketStatus;
  qrValue: string | null;
  checkedInAt: string | null;
  createdAt: string;
}
