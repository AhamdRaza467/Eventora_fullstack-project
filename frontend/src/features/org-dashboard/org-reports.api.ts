import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  EventBuyerItem,
  EventStats,
  OrganizationStats,
} from './org-reports.types';

export async function fetchEventBuyers(
  organizationId: string,
  eventId: string,
  params?: { page?: number; limit?: number },
): Promise<{ items: EventBuyerItem[]; meta: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<EventBuyerItem[]>>(
    `/organizations/${organizationId}/events/${eventId}/buyers`,
    {
      params: {
        page: params?.page ?? 1,
        limit: params?.limit ?? 20,
      },
    },
  );
  return {
    items: response.data.data,
    meta: response.data.meta ?? {
      page: params?.page ?? 1,
      limit: params?.limit ?? 20,
      total: response.data.data.length,
    },
  };
}

export async function fetchEventStats(
  organizationId: string,
  eventId: string,
): Promise<EventStats> {
  const response = await apiClient.get<ApiSuccessResponse<EventStats>>(
    `/organizations/${organizationId}/events/${eventId}/stats`,
  );
  return response.data.data;
}

export async function fetchOrganizationStats(
  organizationId: string,
): Promise<OrganizationStats> {
  const response = await apiClient.get<ApiSuccessResponse<OrganizationStats>>(
    `/organizations/${organizationId}/stats`,
  );
  return response.data.data;
}
