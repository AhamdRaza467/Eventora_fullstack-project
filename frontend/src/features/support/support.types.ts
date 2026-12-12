export type ConversationStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export type MessageSenderRole = 'CUSTOMER' | 'ORG_ADMIN';

export interface SupportParticipant {
  id: string;
  name: string;
}

export interface CustomerConversationView {
  id: string;
  status: ConversationStatus;
  organization: {
    id: string;
    name: string;
    slug: string;
  };
  order: {
    id: string;
    status: string;
  } | null;
  lastMessageAt: string;
  unread: boolean;
  createdAt: string;
}

export interface OrgConversationView {
  id: string;
  status: ConversationStatus;
  customer: SupportParticipant;
  order: {
    id: string;
    status: string;
    reviewReason: string | null;
    paymentStatus: string | null;
    amountPaisa: number;
    currency: 'PKR';
    merchantReference: string | null;
    providerReference: string | null;
  } | null;
  lastMessageAt: string;
  unread: boolean;
  createdAt: string;
}

export interface SupportMessage {
  id: string;
  conversationId: string;
  sender: SupportParticipant;
  senderRole: MessageSenderRole;
  body: string;
  createdAt: string;
}

export interface CursorMeta {
  limit: number;
  hasMore: boolean;
}

export interface StartConversationResponse {
  conversation: CustomerConversationView;
  message: SupportMessage;
  reused: boolean;
}

export interface SendMessageResponse {
  message: SupportMessage;
  conversationStatus: ConversationStatus;
}
