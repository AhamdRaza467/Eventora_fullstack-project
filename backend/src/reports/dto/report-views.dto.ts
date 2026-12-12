import { ApiProperty } from '@nestjs/swagger';
import { TicketStatus } from '../../tickets/tickets.enums.js';

export class EventBuyerItemDto {
  @ApiProperty({ format: 'uuid' })
  ticketId!: string;

  @ApiProperty()
  attendeeName!: string;

  @ApiProperty()
  ticketTypeName!: string;

  @ApiProperty()
  purchaserName!: string;

  @ApiProperty({ enum: Object.values(TicketStatus) })
  status!: TicketStatus;
}

export class TicketTypeSalesStatDto {
  @ApiProperty({ format: 'uuid' })
  ticketTypeId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  sold!: number;
}

export class EventStatsDto {
  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiProperty()
  revenuePaisa!: number;

  @ApiProperty()
  ticketsSold!: number;

  @ApiProperty()
  checkedIn!: number;

  @ApiProperty()
  validTickets!: number;

  @ApiProperty({ example: 68.42 })
  attendanceRate!: number;

  @ApiProperty({ type: [TicketTypeSalesStatDto] })
  byTicketType!: TicketTypeSalesStatDto[];
}

export class OrganizationStatsDto {
  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiProperty()
  eventsCount!: number;

  @ApiProperty()
  revenuePaisa!: number;

  @ApiProperty()
  ticketsSold!: number;

  @ApiProperty()
  checkedIn!: number;

  @ApiProperty()
  validTickets!: number;

  @ApiProperty({ example: 68.42 })
  attendanceRate!: number;
}
