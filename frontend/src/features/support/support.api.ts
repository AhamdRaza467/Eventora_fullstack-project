import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  ConversationStatus,
  CursorMeta,
  CustomerConversationView,
  OrgConversationView,
  SendMessageResponse,
  StartConversationResponse,
  SupportMessage,
} from './support.types';

export async function startOrContinueSupportConversation(payload: {
  organizationId?: string;
  orderId?: string;
  message: string;
}): Promise<StartConversationResponse> {
  const response = await apiClient.post<
    ApiSuccessResponse<StartConversationResponse>
  >('/support/conversations', payload);
  return response.data.data;
}

export async function fetchMySupportConversations(params?: {
  page?: number;
  limit?: number;
}): Promise<{ items: CustomerConversationView[]; meta: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<CustomerConversationView[]>
  >('/support/conversations', {
    params: { page: params?.page ?? 1, limit: params?.limit ?? 20 },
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

export async function fetchOrgSupportInbox(
  organizationId: string,
  params?: { status?: ConversationStatus; page?: number; limit?: number },
): Promise<{ items: OrgConversationView[]; meta: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<OrgConversationView[]>
  >(`/organizations/${organizationId}/support/conversations`, {
    params: {
      ...(params?.status ? { status: params.status } : {}),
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

export async function fetchSupportConversation(
  conversationId: string,
): Promise<CustomerConversationView | OrgConversationView> {
  const response = await apiClient.get<
    ApiSuccessResponse<CustomerConversationView | OrgConversationView>
  >(`/support/conversations/${conversationId}`);
  return response.data.data;
}

export async function fetchSupportMessages(
  conversationId: string,
  params?: { limit?: number; after?: string; before?: string },
): Promise<{ items: SupportMessage[]; meta: CursorMeta }> {
  const response = await apiClient.get<
    { data: SupportMessage[]; meta?: CursorMeta }
  >(`/support/conversations/${conversationId}/messages`, {
    params: {
      limit: params?.limit ?? 20,
      ...(params?.after ? { after: params.after } : {}),
      ...(params?.before ? { before: params.before } : {}),
    },
  });
  return {
    items: response.data.data,
    meta: response.data.meta ?? {
      limit: params?.limit ?? 20,
      hasMore: false,
    },
  };
}

export async function sendSupportMessage(
  conversationId: string,
  body: string,
): Promise<SendMessageResponse> {
  const response = await apiClient.post<
    ApiSuccessResponse<SendMessageResponse>
  >(`/support/conversations/${conversationId}/messages`, { body });
  return response.data.data;
}

export async function updateSupportConversationStatus(
  conversationId: string,
  status: 'IN_PROGRESS' | 'RESOLVED',
): Promise<OrgConversationView> {
  const response = await apiClient.patch<
    ApiSuccessResponse<OrgConversationView>
  >(`/support/conversations/${conversationId}/status`, { status });
  return response.data.data;
}
