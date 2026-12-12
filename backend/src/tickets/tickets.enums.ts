export const TicketStatus = {
  ISSUED: 'ISSUED',
  CHECKED_IN: 'CHECKED_IN',
  VOIDED: 'VOIDED',
} as const;

export type TicketStatus = (typeof TicketStatus)[keyof typeof TicketStatus];
