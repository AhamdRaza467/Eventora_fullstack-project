import type { TicketStatus } from '../tickets/tickets.types';

export interface EventBuyerItem {
  ticketId: string;
  attendeeName: string;
  ticketTypeName: string;
  purchaserName: string;
  status: TicketStatus;
}

export interface TicketTypeSalesStat {
  ticketTypeId: string;
  name: string;
  quantity: number;
  sold: number;
}

export interface EventStats {
  currency: 'PKR';
  revenuePaisa: number;
  ticketsSold: number;
  checkedIn: number;
  validTickets: number;
  attendanceRate: number;
  byTicketType: TicketTypeSalesStat[];
}

export interface OrganizationStats {
  currency: 'PKR';
  eventsCount: number;
  revenuePaisa: number;
  ticketsSold: number;
  checkedIn: number;
  validTickets: number;
  attendanceRate: number;
}
