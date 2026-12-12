import { apiClient } from '../../api/client';
import type { ApiSuccessResponse, PaginationMeta } from '../../types/api';
import type {
  AddOrgAdminPayload,
  CreateOrganizationPayload,
  OrganizationAdminMember,
  OrganizationMemberView,
  PublicOrganizationPageData,
} from './organizations.types';

export async function createOrganization(
  payload: CreateOrganizationPayload,
): Promise<OrganizationMemberView> {
  const response = await apiClient.post<
    ApiSuccessResponse<OrganizationMemberView>
  >('/organizations', payload);
  return response.data.data;
}

export async function fetchMyOrganizations(
  page = 1,
  limit = 20,
): Promise<{ items: OrganizationMemberView[]; meta?: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<OrganizationMemberView[]>
  >('/organizations/me', { params: { page, limit } });
  return {
    items: response.data.data,
    meta: response.data.meta,
  };
}

export async function fetchOrganizationDetails(
  organizationId: string,
): Promise<OrganizationMemberView> {
  const response = await apiClient.get<
    ApiSuccessResponse<OrganizationMemberView>
  >(`/organizations/${organizationId}`);
  return response.data.data;
}

export async function fetchOrganizationMembers(
  organizationId: string,
  page = 1,
  limit = 20,
): Promise<{ items: OrganizationAdminMember[]; meta?: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<OrganizationAdminMember[]>
  >(`/organizations/${organizationId}/members`, { params: { page, limit } });
  return {
    items: response.data.data,
    meta: response.data.meta,
  };
}

export async function addOrganizationAdmin(
  organizationId: string,
  payload: AddOrgAdminPayload,
): Promise<{ member: OrganizationAdminMember; created: boolean }> {
  const response = await apiClient.post<
    ApiSuccessResponse<OrganizationAdminMember>
  >(`/organizations/${organizationId}/admins`, payload);
  return {
    member: response.data.data,
    created: response.status === 201,
  };
}

export async function fetchPublicOrganization(
  slug: string,
  page = 1,
  limit = 20,
): Promise<{ data: PublicOrganizationPageData; meta?: PaginationMeta }> {
  const response = await apiClient.get<
    ApiSuccessResponse<PublicOrganizationPageData>
  >(`/public/organizations/${encodeURIComponent(slug)}`, {
    params: { page, limit },
  });
  return {
    data: response.data.data,
    meta: response.data.meta,
  };
}
