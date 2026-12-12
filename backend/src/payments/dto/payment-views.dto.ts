import { ApiProperty } from '@nestjs/swagger';
import {
  OrderStatus,
  PaymentStatus,
  ReviewReason,
} from '../../orders/orders.enums.js';

export class PaymentRedirectDto {
  @ApiProperty({ enum: ['GET', 'POST'] })
  method!: 'GET' | 'POST';

  @ApiProperty()
  url!: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  fields!: Record<string, string>;
}

export class PayOrderResponseDto {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ enum: Object.values(PaymentStatus) })
  paymentStatus!: PaymentStatus;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty({ type: PaymentRedirectDto })
  redirect!: PaymentRedirectDto;
}

export class OrgOrderUserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class OrgOrderEventSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;
}

export class OrgOrderTicketTypeSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class OrgOrderPaymentSummaryDto {
  @ApiProperty({ enum: Object.values(PaymentStatus) })
  status!: PaymentStatus;

  @ApiProperty()
  amountPaisa!: number;

  @ApiProperty()
  merchantReference!: string;

  @ApiProperty({ nullable: true })
  providerReference!: string | null;

  @ApiProperty({ nullable: true })
  providerMessage!: string | null;
}

export class OrgOrderRefundViewDto {
  @ApiProperty()
  startedAt!: string;

  @ApiProperty({ nullable: true })
  refundReference!: string | null;

  @ApiProperty({ nullable: true })
  note!: string | null;

  @ApiProperty({ nullable: true })
  resolvedAt!: string | null;

  @ApiProperty({ type: OrgOrderUserSummaryDto, nullable: true })
  resolvedBy!: OrgOrderUserSummaryDto | null;
}

export class OrgOrderViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(OrderStatus) })
  status!: OrderStatus;

  @ApiProperty({ enum: Object.values(ReviewReason), nullable: true })
  reviewReason!: ReviewReason | null;

  @ApiProperty({ nullable: true })
  reviewRequiredAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  expiresAt!: string;

  @ApiProperty({ nullable: true })
  paidAt!: string | null;

  @ApiProperty({ type: OrgOrderUserSummaryDto })
  purchaser!: OrgOrderUserSummaryDto;

  @ApiProperty({ type: OrgOrderEventSummaryDto })
  event!: OrgOrderEventSummaryDto;

  @ApiProperty({ type: OrgOrderTicketTypeSummaryDto })
  ticketType!: OrgOrderTicketTypeSummaryDto;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  totalAmountPaisa!: number;

  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiProperty({ type: OrgOrderPaymentSummaryDto, nullable: true })
  payment!: OrgOrderPaymentSummaryDto | null;

  @ApiProperty({ type: OrgOrderRefundViewDto, nullable: true })
  refund!: OrgOrderRefundViewDto | null;
}
