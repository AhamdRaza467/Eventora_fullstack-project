import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type { OrganizationStatus } from '../org-dashboard/organizations.types';
import type { AdminOrganizationItem } from './admin.types';

export async function fetchAdminOrganizations(
  page = 1,
  limit = 20,
  status?: OrganizationStatus,
): Promise<{ items: AdminOrganizationItem[]; meta?: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<AdminOrganizationItem[]>
  >('/admin/organizations', {
    params: status ? { page, limit, status } : { page, limit },
  });
  return {
    items: response.data.data,
    meta: response.data.meta,
  };
}

export async function suspendOrganization(
  organizationId: string,
): Promise<AdminOrganizationItem> {
  const response = await apiClient.post<
    ApiSuccessResponse<AdminOrganizationItem>
  >(`/admin/organizations/${organizationId}/suspend`);
  return response.data.data;
}

export async function reactivateOrganization(
  organizationId: string,
): Promise<AdminOrganizationItem> {
  const response = await apiClient.post<
    ApiSuccessResponse<AdminOrganizationItem>
  >(`/admin/organizations/${organizationId}/reactivate`);
  return response.data.data;
}
