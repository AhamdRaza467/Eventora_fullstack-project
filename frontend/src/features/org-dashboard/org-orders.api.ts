import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type { OrderStatus } from '../orders/orders.types';
import type { OrgOrderView } from './org-orders.types';

export async function fetchOrgEventOrders(
  organizationId: string,
  eventId: string,
  params: { status?: OrderStatus; page?: number; limit?: number },
): Promise<{ items: OrgOrderView[]; meta: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<OrgOrderView[]>>(
    `/organizations/${organizationId}/events/${eventId}/orders`,
    {
      params: {
        ...(params.status ? { status: params.status } : {}),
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

export async function fetchOrgNeedsReviewOrders(
  organizationId: string,
  params: {
    status?: 'REVIEW_REQUIRED' | 'REFUND_PENDING';
    page?: number;
    limit?: number;
  },
): Promise<{ items: OrgOrderView[]; meta: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<OrgOrderView[]>>(
    `/organizations/${organizationId}/orders/needs-review`,
    {
      params: {
        ...(params.status ? { status: params.status } : {}),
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

export async function recheckOrgOrderPayment(
  organizationId: string,
  orderId: string,
): Promise<OrgOrderView> {
  const response = await apiClient.post<ApiSuccessResponse<OrgOrderView>>(
    `/organizations/${organizationId}/orders/${orderId}/recheck-payment`,
    {},
  );
  return response.data.data;
}

export async function issueOrgReviewTickets(
  organizationId: string,
  orderId: string,
): Promise<OrgOrderView> {
  const response = await apiClient.post<ApiSuccessResponse<OrgOrderView>>(
    `/organizations/${organizationId}/orders/${orderId}/issue-tickets`,
    {},
  );
  return response.data.data;
}

export async function startOrgManualRefund(
  organizationId: string,
  orderId: string,
): Promise<OrgOrderView> {
  const response = await apiClient.post<ApiSuccessResponse<OrgOrderView>>(
    `/organizations/${organizationId}/orders/${orderId}/start-refund`,
    {},
  );
  return response.data.data;
}

export async function markOrgOrderRefunded(
  organizationId: string,
  orderId: string,
  payload: { refundReference: string; note?: string | null },
): Promise<OrgOrderView> {
  const response = await apiClient.post<ApiSuccessResponse<OrgOrderView>>(
    `/organizations/${organizationId}/orders/${orderId}/mark-refunded`,
    payload,
  );
  return response.data.data;
}
