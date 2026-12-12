export const ConversationStatus = {
  OPEN: 'OPEN',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
} as const;

export type ConversationStatus =
  (typeof ConversationStatus)[keyof typeof ConversationStatus];

export const MessageSenderRole = {
  CUSTOMER: 'CUSTOMER',
  ORG_ADMIN: 'ORG_ADMIN',
} as const;

export type MessageSenderRole =
  (typeof MessageSenderRole)[keyof typeof MessageSenderRole];
