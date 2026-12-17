import { TICKET_DOCUMENT_FILENAME } from './ticket-document.ts';

export const TICKET_SHARE_UNAVAILABLE =
  'Native PDF sharing is unavailable here. Use Download PDF, then share the saved file from your device.';
export const PREPARED_SHARE_LIFETIME_MS = 60_000;

export type TicketShareNavigator = Partial<
  Pick<Navigator, 'canShare' | 'share'>
>;
export interface PreparedTicketShare {
  file: File;
  preparedAt: number;
}

export function createTicketShareFile(pdf: Blob): File {
  return new File([pdf], TICKET_DOCUMENT_FILENAME, { type: 'application/pdf' });
}

export function canShareTicketFile(
  file: File,
  api: TicketShareNavigator = navigator,
): boolean {
  if (typeof api.canShare !== 'function' || typeof api.share !== 'function')
    return false;
  try {
    // Test the actual PDF; text/URL support does not establish file support.
    return api.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function isPreparedShareCurrent(
  prepared: PreparedTicketShare,
  now = Date.now(),
): boolean {
  const age = now - prepared.preparedAt;
  return age >= 0 && age < PREPARED_SHARE_LIFETIME_MS;
}

/** Call synchronously from a click: never await refresh/generation before this call. */
export function shareTicketFile(
  file: File,
  api: TicketShareNavigator = navigator,
): Promise<void> {
  if (!canShareTicketFile(file, api))
    return Promise.reject(new Error(TICKET_SHARE_UNAVAILABLE));
  return api.share!({ files: [file], title: 'Eventora Ticket' });
}

export function isShareCancellation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'AbortError'
  );
}
