import type { ScannerAssignedEvent } from './checkin.types';

export type ScanWindowTone = 'open' | 'pending' | 'closed';

export interface ScanWindowStatus {
  label: string;
  tone: ScanWindowTone;
  eligible: boolean;
}

export function describeScanWindow(
  event: ScannerAssignedEvent['event'],
  nowMs: number,
): ScanWindowStatus {
  if (event.status === 'CANCELLED') {
    return {
      label: 'CANCELLED — Scans return NOT_ELIGIBLE',
      tone: 'closed',
      eligible: false,
    };
  }
  if (event.status !== 'PUBLISHED') {
    return {
      label: `${event.status} — Not eligible for check-in`,
      tone: 'pending',
      eligible: false,
    };
  }

  const startMs = new Date(event.startTime).getTime();
  const endMs = new Date(event.endTime).getTime();
  const opensAtMs = startMs - 2 * 60 * 60 * 1000;

  if (nowMs < opensAtMs) {
    return {
      label: 'Window opens 2h before start',
      tone: 'pending',
      eligible: false,
    };
  }
  if (nowMs > endMs) {
    return {
      label: 'Event ended — Window closed',
      tone: 'closed',
      eligible: false,
    };
  }

  return {
    label: 'Scan Window Open',
    tone: 'open',
    eligible: true,
  };
}
