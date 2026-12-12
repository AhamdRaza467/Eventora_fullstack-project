import type { EventStatus } from '../events/events.types';

export type ScannerAssignmentStatus = 'ACTIVE' | 'REVOKED';

export type CheckinScanResult =
  | 'VALID'
  | 'ALREADY_USED'
  | 'INVALID'
  | 'WRONG_EVENT'
  | 'NOT_ELIGIBLE'
  | 'NOT_ASSIGNED';

export interface ScannerAssignedEvent {
  assignmentId: string;
  organizationName: string;
  event: {
    id: string;
    title: string;
    venue: string;
    startTime: string;
    endTime: string;
    status: EventStatus;
  };
}

export interface ScannerAssignment {
  id: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
  status: ScannerAssignmentStatus;
  createdAt: string;
  revokedAt: string | null;
}

export interface RevokeScannerResponse {
  id: string;
  status: ScannerAssignmentStatus;
  revokedAt: string;
}

export interface ScanQrResponse {
  result: CheckinScanResult;
  ticket?: {
    attendeeName: string;
    ticketTypeName: string;
    purchaserRollNumber: string | null;
  };
  checkedInAt?: string;
  scannerName?: string;
}
