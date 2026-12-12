import type { OrganizationStatus } from '../org-dashboard/organizations.types';

export interface AdminOrganizationItem {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  eventsCount: number;
  createdAt: string;
}
