import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  OrderStatus,
  PaymentStatus,
  ReviewReason,
} from '../../orders/orders.enums.js';
import { ConversationStatus, MessageSenderRole } from '../support.enums.js';

export class SupportParticipantDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class SupportOrgSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;
}

export class CustomerSupportOrderSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(OrderStatus) })
  status!: OrderStatus;
}

export class OrgSupportOrderContextDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(OrderStatus) })
  status!: OrderStatus;

  @ApiPropertyOptional({ nullable: true, enum: Object.values(ReviewReason) })
  reviewReason!: ReviewReason | null;

  @ApiPropertyOptional({ nullable: true, enum: Object.values(PaymentStatus) })
  paymentStatus!: PaymentStatus | null;

  @ApiProperty()
  amountPaisa!: number;

  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiPropertyOptional({ nullable: true })
  merchantReference!: string | null;

  @ApiPropertyOptional({ nullable: true })
  providerReference!: string | null;
}

export class SupportMessageDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  conversationId!: string;

  @ApiProperty({ type: SupportParticipantDto })
  sender!: SupportParticipantDto;

  @ApiProperty({ enum: Object.values(MessageSenderRole) })
  senderRole!: MessageSenderRole;

  @ApiProperty()
  body!: string;

  @ApiProperty()
  createdAt!: string;
}

export class CustomerConversationViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(ConversationStatus) })
  status!: ConversationStatus;

  @ApiProperty({ type: SupportOrgSummaryDto })
  organization!: SupportOrgSummaryDto;

  @ApiPropertyOptional({ nullable: true, type: CustomerSupportOrderSummaryDto })
  order!: CustomerSupportOrderSummaryDto | null;

  @ApiProperty()
  lastMessageAt!: string;

  @ApiProperty()
  unread!: boolean;

  @ApiProperty()
  createdAt!: string;
}

export class OrgConversationViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(ConversationStatus) })
  status!: ConversationStatus;

  @ApiProperty({ type: SupportParticipantDto })
  customer!: SupportParticipantDto;

  @ApiPropertyOptional({ nullable: true, type: OrgSupportOrderContextDto })
  order!: OrgSupportOrderContextDto | null;

  @ApiProperty()
  lastMessageAt!: string;

  @ApiProperty()
  unread!: boolean;

  @ApiProperty()
  createdAt!: string;
}

export class StartConversationResponseDto {
  @ApiProperty({ type: CustomerConversationViewDto })
  conversation!: CustomerConversationViewDto;

  @ApiProperty({ type: SupportMessageDto })
  message!: SupportMessageDto;

  @ApiProperty()
  reused!: boolean;
}

export class SendMessageResponseDto {
  @ApiProperty({ type: SupportMessageDto })
  message!: SupportMessageDto;

  @ApiProperty({ enum: Object.values(ConversationStatus) })
  conversationStatus!: ConversationStatus;
}
