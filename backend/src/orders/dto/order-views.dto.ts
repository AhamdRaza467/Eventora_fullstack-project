import { ApiProperty } from '@nestjs/swagger';
import { EventStatus } from '../../events/events.enums.js';
import { OrderStatus, PaymentStatus } from '../orders.enums.js';

export class OrderEventSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Developer Summit' })
  title!: string;

  @ApiProperty()
  startTime!: string;

  @ApiProperty()
  endTime!: string;

  @ApiProperty({ example: 'Air University Islamabad' })
  venue!: string;

  @ApiProperty({ enum: Object.values(EventStatus) })
  status!: EventStatus;
}

export class OrderTicketTypeSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'General Admission' })
  name!: string;
}

export class OrderAttendeeViewDto {
  @ApiProperty({ example: 1 })
  seqNo!: number;

  @ApiProperty({ example: 'Ali Khan' })
  name!: string;
}

export class CustomerPaymentViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MOCK' })
  provider!: string;

  @ApiProperty({ enum: Object.values(PaymentStatus) })
  status!: PaymentStatus;

  @ApiProperty({ example: 300000 })
  amountPaisa!: number;

  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiProperty()
  merchantReference!: string;

  @ApiProperty({ nullable: true })
  providerReference!: string | null;
}

class CustomerOrderBaseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(OrderStatus) })
  status!: OrderStatus;

  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiProperty({ type: OrderEventSummaryDto })
  event!: OrderEventSummaryDto;

  @ApiProperty({ type: OrderTicketTypeSummaryDto })
  ticketType!: OrderTicketTypeSummaryDto;

  @ApiProperty({ example: 2 })
  quantity!: number;

  @ApiProperty({ example: 150000 })
  unitPricePaisa!: number;

  @ApiProperty({ example: 300000 })
  totalAmountPaisa!: number;

  @ApiProperty()
  expiresAt!: string;

  @ApiProperty({ nullable: true })
  paidAt!: string | null;

  @ApiProperty()
  createdAt!: string;
}

export class CheckoutOrderDto extends CustomerOrderBaseDto {
  @ApiProperty({ type: [OrderAttendeeViewDto] })
  attendees!: OrderAttendeeViewDto[];

  @ApiProperty({ example: false })
  reused!: boolean;
}

export class OrderListItemDto extends CustomerOrderBaseDto {
  @ApiProperty({ enum: Object.values(PaymentStatus), nullable: true })
  paymentStatus!: PaymentStatus | null;
}

export class OrderDetailDto extends CustomerOrderBaseDto {
  @ApiProperty({ type: [OrderAttendeeViewDto] })
  attendees!: OrderAttendeeViewDto[];

  @ApiProperty({ type: CustomerPaymentViewDto, nullable: true })
  payment!: CustomerPaymentViewDto | null;

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  tickets!: unknown[];
}
