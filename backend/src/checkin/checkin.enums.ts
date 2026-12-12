export const ScannerAssignmentStatus = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
} as const;

export type ScannerAssignmentStatus =
  (typeof ScannerAssignmentStatus)[keyof typeof ScannerAssignmentStatus];

export const CheckinScanResult = {
  VALID: 'VALID',
  ALREADY_USED: 'ALREADY_USED',
  INVALID: 'INVALID',
  WRONG_EVENT: 'WRONG_EVENT',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  NOT_ASSIGNED: 'NOT_ASSIGNED',
} as const;

export type CheckinScanResult =
  (typeof CheckinScanResult)[keyof typeof CheckinScanResult];
