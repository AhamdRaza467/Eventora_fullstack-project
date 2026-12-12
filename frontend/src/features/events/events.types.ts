export type EventCategory =
  | 'TECHNOLOGY'
  | 'SEMINAR'
  | 'SPORTS'
  | 'CONCERT'
  | 'COMPETITION';

export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED';

export type PublishFailureReason =
  | 'NO_TICKET_TYPES'
  | 'START_IN_PAST'
  | 'CAPACITY_EXCEEDED';

export interface EventOrganizationSummary {
  id: string;
  name: string;
  slug: string;
}

export interface PublicTicketType {
  id: string;
  name: string;
  pricePaisa: number;
  currency: 'PKR';
  available: number;
  salesStartAt: string | null;
  salesEndAt: string | null;
}

export interface OrganizationTicketType extends PublicTicketType {
  eventId: string;
  quantity: number;
  sold: number;
}

export interface PublicEventListItem {
  id: string;
  title: string;
  category: EventCategory;
  startTime: string;
  endTime: string;
  venue: string;
  coverImageUrl: string | null;
  fromPricePaisa: number;
  organization: EventOrganizationSummary;
}

export interface PublicEventDetail extends PublicEventListItem {
  description: string;
  capacity: number;
  ticketTypes: PublicTicketType[];
}

export interface OrganizationEventView {
  id: string;
  organizationId: string;
  title: string;
  category: EventCategory;
  description: string;
  venue: string;
  startTime: string;
  endTime: string;
  capacity: number;
  coverImageUrl: string | null;
  status: EventStatus;
  publishedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationEventDetail extends OrganizationEventView {
  ticketTypes: OrganizationTicketType[];
}

export interface DiscoverEventsParams {
  q?: string;
  category?: EventCategory;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface CreateEventPayload {
  title: string;
  category: EventCategory;
  description: string;
  venue: string;
  startTime: string;
  endTime: string;
  capacity: number;
  coverImageUrl?: string | null;
}

export type UpdateEventPayload = Partial<CreateEventPayload>;

export interface CreateTicketTypePayload {
  name: string;
  pricePaisa: number;
  quantity: number;
  salesStartAt?: string | null;
  salesEndAt?: string | null;
}

export type UpdateTicketTypePayload = Partial<CreateTicketTypePayload>;
