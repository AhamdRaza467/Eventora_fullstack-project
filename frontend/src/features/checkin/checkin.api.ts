import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  RevokeScannerResponse,
  ScanQrResponse,
  ScannerAssignedEvent,
  ScannerAssignment,
} from './checkin.types';

export async function fetchMyAssignedScannerEvents(params?: {
  page?: number;
  limit?: number;
}): Promise<{ items: ScannerAssignedEvent[]; meta: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<ScannerAssignedEvent[]>
  >('/scanner/events', {
    params: {
      page: params?.page ?? 1,
      limit: params?.limit ?? 20,
    },
  });
  return {
    items: response.data.data,
    meta: response.data.meta ?? {
      page: params?.page ?? 1,
      limit: params?.limit ?? 20,
      total: response.data.data.length,
    },
  };
}

export async function fetchMyAssignedScannerEvent(
  eventId: string,
): Promise<ScannerAssignedEvent> {
  const response = await apiClient.get<ApiSuccessResponse<ScannerAssignedEvent>>(
    `/scanner/events/${eventId}`,
  );
  return response.data.data;
}

export async function scanTicketQr(payload: {
  eventId: string;
  qrValue: string;
}): Promise<ScanQrResponse> {
  const response = await apiClient.post<ApiSuccessResponse<ScanQrResponse>>(
    '/checkin/scan',
    payload,
  );
  return response.data.data;
}

export async function fetchEventScanners(
  organizationId: string,
  eventId: string,
  params?: { page?: number; limit?: number },
): Promise<{ items: ScannerAssignment[]; meta: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<ScannerAssignment[]>>(
    `/organizations/${organizationId}/events/${eventId}/scanners`,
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

export async function assignEventScanner(
  organizationId: string,
  eventId: string,
  email: string,
): Promise<ScannerAssignment> {
  const response = await apiClient.post<ApiSuccessResponse<ScannerAssignment>>(
    `/organizations/${organizationId}/events/${eventId}/scanners`,
    { email },
  );
  return response.data.data;
}

export async function revokeEventScanner(
  organizationId: string,
  eventId: string,
  assignmentId: string,
): Promise<RevokeScannerResponse> {
  const response = await apiClient.post<
    ApiSuccessResponse<RevokeScannerResponse>
  >(
    `/organizations/${organizationId}/events/${eventId}/scanners/${assignmentId}/revoke`,
    {},
  );
  return response.data.data;
}
