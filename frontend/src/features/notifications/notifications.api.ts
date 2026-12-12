import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  MarkAllReadResponse,
  NotificationItem,
  UnreadCountResponse,
} from './notifications.types';

export async function fetchNotifications(
  page = 1,
  limit = 20,
): Promise<{ items: NotificationItem[]; meta?: PaginationMeta }> {
  const response = await apiClient.get<ApiSuccessResponse<NotificationItem[]>>(
    '/notifications',
    { params: { page, limit } },
  );
  return {
    items: response.data.data,
    meta: response.data.meta,
  };
}

export async function fetchUnreadCount(): Promise<UnreadCountResponse> {
  const response = await apiClient.get<ApiSuccessResponse<UnreadCountResponse>>(
    '/notifications/unread-count',
  );
  return response.data.data;
}

export async function markNotificationRead(
  notificationId: string,
): Promise<NotificationItem> {
  const response = await apiClient.patch<ApiSuccessResponse<NotificationItem>>(
    `/notifications/${notificationId}/read`,
  );
  return response.data.data;
}

export async function markAllNotificationsRead(): Promise<MarkAllReadResponse> {
  const response = await apiClient.patch<ApiSuccessResponse<MarkAllReadResponse>>(
    '/notifications/read-all',
  );
  return response.data.data;
}
