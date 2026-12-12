import { formatEventDateTime } from '../events/events.formatters';
import type { PublicTicketType } from '../events/events.types';

export function isTierOpenForSale(
  tier: PublicTicketType,
  nowMs: number,
): boolean {
  if (tier.available <= 0) return false;
  if (tier.salesStartAt && new Date(tier.salesStartAt).getTime() > nowMs) {
    return false;
  }
  if (tier.salesEndAt && new Date(tier.salesEndAt).getTime() <= nowMs) {
    return false;
  }
  return true;
}

export function getTierUnavailableReason(
  tier: PublicTicketType,
  nowMs: number,
  eventEnded: boolean,
): string | null {
  if (eventEnded) {
    return 'Event has already ended';
  }
  if (tier.available <= 0) {
    return 'Sold out';
  }
  if (tier.salesStartAt && new Date(tier.salesStartAt).getTime() > nowMs) {
    return `Sales open ${formatEventDateTime(tier.salesStartAt)}`;
  }
  if (tier.salesEndAt && new Date(tier.salesEndAt).getTime() <= nowMs) {
    return `Sales closed (${formatEventDateTime(tier.salesEndAt)})`;
  }
  return null;
}

export function selectActiveEligibleTier(
  ticketTypes: PublicTicketType[],
  selectedTierId: string,
  requestedTierId: string,
  nowMs: number,
  eventEnded: boolean,
): PublicTicketType | null {
  if (eventEnded) {
    return null;
  }
  return (
    ticketTypes.find(
      (t) => t.id === selectedTierId && isTierOpenForSale(t, nowMs),
    ) ??
    ticketTypes.find(
      (t) => t.id === requestedTierId && isTierOpenForSale(t, nowMs),
    ) ??
    ticketTypes.find((t) => isTierOpenForSale(t, nowMs)) ??
    null
  );
}
