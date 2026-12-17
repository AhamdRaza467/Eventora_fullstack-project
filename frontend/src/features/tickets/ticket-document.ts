import QRCode from 'qrcode';
import {
  formatEventDateRange,
  formatEventDateTime,
} from '../events/events.formatters.ts';
import type { TicketView } from './tickets.types.ts';

export const TICKET_DOCUMENT_FILENAME = 'eventora-ticket.pdf';
export const TICKET_ENTRY_NOTE =
  'Present this ticket and your student ID at the gate. Entry is verified online and each ticket can be checked in only once.';
export const TICKET_STATUS_NOTE =
  'Issued status confirmed at export. Entry is verified online at the gate.';

export interface TicketDocument {
  reference: string;
  eventTitle: string;
  schedule: string;
  venue: string;
  attendeeName: string;
  ticketTier: string;
  issuedAt: string;
  status: 'ISSUED';
  statusLabel: string;
  qr: { size: number; runs: Array<{ x: number; y: number; width: number }> };
}

/** A refreshed, owner-authorized TicketView is the sole source for both exports. */
export function createTicketDocument(ticket: TicketView): TicketDocument {
  if (ticket.status !== 'ISSUED' || !ticket.qrValue) {
    throw new Error(
      'This ticket is no longer available for QR export. Only issued tickets can be downloaded or printed.',
    );
  }

  // Encode the supplied credential verbatim. Signing remains exclusively on the backend.
  const { modules } = QRCode.create(ticket.qrValue, {
    errorCorrectionLevel: 'M',
  });
  const runs: TicketDocument['qr']['runs'] = [];
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue;
      const start = x;
      while (x + 1 < modules.size && modules.get(y, x + 1)) x++;
      runs.push({ x: start + 4, y: y + 4, width: x - start + 1 });
    }
  }

  return {
    reference: ticket.id,
    eventTitle: ticket.eventTitle,
    schedule: `${formatEventDateRange(ticket.eventStartTime, ticket.eventEndTime)} (Pakistan time)`,
    venue: ticket.venue,
    attendeeName: ticket.attendeeName,
    ticketTier: ticket.ticketTypeName,
    issuedAt: `${formatEventDateTime(ticket.createdAt)} (Pakistan time)`,
    status: 'ISSUED',
    statusLabel: 'Active Pass - Issued',
    qr: { size: modules.size + 8, runs },
  };
}

export function ticketQrSvg(qr: TicketDocument['qr']): string {
  const path = qr.runs
    .map(({ x, y, width }) => `M${x} ${y}h${width}v1h-${width}z`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${qr.size} ${qr.size}" role="img" aria-label="Ticket entry QR" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

/** Shared guard used before either renderer; a failed refresh never uses cached data. */
export async function refreshTicketDocument(
  ticketId: string,
  fetchOwnedTicket: (id: string) => Promise<TicketView>,
  onRefreshed: (ticket: TicketView) => void,
): Promise<TicketDocument> {
  const ticket = await fetchOwnedTicket(ticketId);
  if (ticket.id !== ticketId)
    throw new Error(
      'Unable to verify this ticket. Please reload and try again.',
    );
  onRefreshed(ticket);
  return createTicketDocument(ticket);
}
