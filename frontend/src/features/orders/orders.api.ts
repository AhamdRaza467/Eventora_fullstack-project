import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  CheckoutOrder,
  CreateOrderPayload,
  OrderDetail,
  OrderListItem,
  OrderStatus,
  PayOrderResponse,
} from './orders.types';

export async function createCheckoutOrder(
  payload: CreateOrderPayload,
): Promise<CheckoutOrder> {
  const response = await apiClient.post<ApiSuccessResponse<CheckoutOrder>>(
    '/orders',
    payload,
  );
  return response.data.data;
}

export async function fetchMyOrders(params: {
  status?: OrderStatus;
  eventId?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: OrderListItem[]; meta: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<OrderListItem[]>>(
    '/orders',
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

export async function fetchMyOrderDetails(
  orderId: string,
): Promise<OrderDetail> {
  const response = await apiClient.get<ApiSuccessResponse<OrderDetail>>(
    `/orders/${orderId}`,
  );
  return response.data.data;
}

export async function startOrderPayment(
  orderId: string,
): Promise<PayOrderResponse> {
  const response = await apiClient.post<ApiSuccessResponse<PayOrderResponse>>(
    `/orders/${orderId}/pay`,
    {},
  );
  return response.data.data;
}

export async function submitMockPaymentCallback(payload: {
  merchantRef: string;
  outcome: 'SUCCESSFUL' | 'PENDING' | 'FAILED' | 'EXPIRED';
  amountPaisa: number;
  currency: string;
  sig: string;
}): Promise<{
  merchantReference: string;
  paymentStatus: string | null;
  orderStatus: string | null;
}> {
  const response = await apiClient.post<
    ApiSuccessResponse<{
      merchantReference: string;
      paymentStatus: string | null;
      orderStatus: string | null;
    }>
  >('/payments/mock/callback', payload);
  return response.data.data;
}
