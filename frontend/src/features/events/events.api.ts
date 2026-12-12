import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  CreateEventPayload,
  CreateTicketTypePayload,
  DiscoverEventsParams,
  EventStatus,
  OrganizationEventDetail,
  OrganizationEventView,
  OrganizationTicketType,
  PublicEventDetail,
  PublicEventListItem,
  UpdateEventPayload,
  UpdateTicketTypePayload,
} from './events.types';

export async function discoverPublicEvents(
  params: DiscoverEventsParams,
): Promise<{ items: PublicEventListItem[]; meta: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<PublicEventListItem[]>
  >('/events', {
    params: {
      ...(params.q ? { q: params.q } : {}),
      ...(params.category ? { category: params.category } : {}),
      ...(params.fromDate ? { fromDate: params.fromDate } : {}),
      ...(params.toDate ? { toDate: params.toDate } : {}),
      page: params.page ?? 1,
      limit: params.limit ?? 12,
    },
  });
  return {
    items: response.data.data,
    meta: response.data.meta ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 12,
      total: response.data.data.length,
    },
  };
}

export async function fetchPublicEventDetails(
  eventId: string,
): Promise<PublicEventDetail> {
  const response = await apiClient.get<ApiSuccessResponse<PublicEventDetail>>(
    `/events/${eventId}`,
  );
  return response.data.data;
}

export async function fetchOrgEvents(
  organizationId: string,
  params: { status?: EventStatus; page?: number; limit?: number },
): Promise<{ items: OrganizationEventView[]; meta: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<OrganizationEventView[]>
  >(`/organizations/${organizationId}/events`, {
    params: {
      ...(params.status ? { status: params.status } : {}),
      page: params.page ?? 1,
      limit: params.limit ?? 20,
    },
  });
  return {
    items: response.data.data,
    meta: response.data.meta ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 20,
      total: response.data.data.length,
    },
  };
}

export async function fetchOrgEventDetails(
  organizationId: string,
  eventId: string,
): Promise<OrganizationEventDetail> {
  const response = await apiClient.get<
    ApiSuccessResponse<OrganizationEventDetail>
  >(`/organizations/${organizationId}/events/${eventId}`);
  return response.data.data;
}

export async function createOrgEvent(
  organizationId: string,
  payload: CreateEventPayload,
): Promise<OrganizationEventView> {
  const response = await apiClient.post<
    ApiSuccessResponse<OrganizationEventView>
  >(`/organizations/${organizationId}/events`, payload);
  return response.data.data;
}

export async function updateOrgEvent(
  organizationId: string,
  eventId: string,
  payload: UpdateEventPayload,
): Promise<OrganizationEventView> {
  const response = await apiClient.patch<
    ApiSuccessResponse<OrganizationEventView>
  >(`/organizations/${organizationId}/events/${eventId}`, payload);
  return response.data.data;
}

export async function deleteOrgDraftEvent(
  organizationId: string,
  eventId: string,
): Promise<void> {
  await apiClient.delete(`/organizations/${organizationId}/events/${eventId}`);
}

export async function publishOrgEvent(
  organizationId: string,
  eventId: string,
): Promise<OrganizationEventView> {
  const response = await apiClient.post<
    ApiSuccessResponse<OrganizationEventView>
  >(`/organizations/${organizationId}/events/${eventId}/publish`, {});
  return response.data.data;
}

export async function cancelOrgEvent(
  organizationId: string,
  eventId: string,
): Promise<OrganizationEventView> {
  const response = await apiClient.post<
    ApiSuccessResponse<OrganizationEventView>
  >(`/organizations/${organizationId}/events/${eventId}/cancel`, {});
  return response.data.data;
}

export async function createTicketType(
  organizationId: string,
  eventId: string,
  payload: CreateTicketTypePayload,
): Promise<OrganizationTicketType> {
  const response = await apiClient.post<
    ApiSuccessResponse<OrganizationTicketType>
  >(`/organizations/${organizationId}/events/${eventId}/ticket-types`, payload);
  return response.data.data;
}

export async function updateTicketType(
  organizationId: string,
  eventId: string,
  ticketTypeId: string,
  payload: UpdateTicketTypePayload,
): Promise<OrganizationTicketType> {
  const response = await apiClient.patch<
    ApiSuccessResponse<OrganizationTicketType>
  >(
    `/organizations/${organizationId}/events/${eventId}/ticket-types/${ticketTypeId}`,
    payload,
  );
  return response.data.data;
}

export async function deleteTicketType(
  organizationId: string,
  eventId: string,
  ticketTypeId: string,
): Promise<void> {
  await apiClient.delete(
    `/organizations/${organizationId}/events/${eventId}/ticket-types/${ticketTypeId}`,
  );
}
