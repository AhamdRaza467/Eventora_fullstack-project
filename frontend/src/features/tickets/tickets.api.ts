import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type { TicketStatus, TicketView } from './tickets.types';

export async function fetchMyTickets(params: {
  status?: TicketStatus;
  eventId?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: TicketView[]; meta: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<TicketView[]>>(
    '/tickets',
    {
      params: {
        ...(params.status ? { status: params.status } : {}),
        ...(params.eventId ? { eventId: params.eventId } : {}),
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    },
  );
  return {
    items: response.data.data,
    meta: response.data.meta ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 20,
      total: response.data.data.length,
    },
  };
}

export async function fetchMyTicket(ticketId: string): Promise<TicketView> {
  const response = await apiClient.get<ApiSuccessResponse<TicketView>>(
    `/tickets/${ticketId}`,
  );
  return response.data.data;
}
