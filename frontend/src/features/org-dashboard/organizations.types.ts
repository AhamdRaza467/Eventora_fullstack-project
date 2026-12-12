import type { PublicEventListItem } from '../events/events.types';

export type OrganizationStatus = 'ACTIVE' | 'SUSPENDED';
export type OrganizationRole = 'ORG_ADMIN';

export interface OrganizationMemberView {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: OrganizationStatus;
  role: OrganizationRole;
  createdAt: string;
}

export interface PublicOrganizationView {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

export interface PublicOrganizationPageData {
  organization: PublicOrganizationView;
  events: PublicEventListItem[];
}

export interface OrganizationAdminMember {
  user: {
    id: string;
    name: string;
    email: string;
  };
  role: OrganizationRole;
  createdAt: string;
}

export interface CreateOrganizationPayload {
  name: string;
  slug: string;
  description?: string | null;
}

export interface AddOrgAdminPayload {
  email: string;
}
