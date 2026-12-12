import { ApiProperty } from '@nestjs/swagger';
import { EventStatus } from '../../events/events.enums.js';
import { TicketStatus } from '../tickets.enums.js';

export class TicketDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty({ example: 'Developer Summit' })
  eventTitle!: string;

  @ApiProperty()
  eventStartTime!: string;

  @ApiProperty()
  eventEndTime!: string;

  @ApiProperty({ example: 'Air University Islamabad' })
  venue!: string;

  @ApiProperty({ enum: Object.values(EventStatus) })
  eventStatus!: EventStatus;

  @ApiProperty({ example: 'General Admission' })
  ticketTypeName!: string;

  @ApiProperty({ example: 'Ali Khan' })
  attendeeName!: string;

  @ApiProperty({ enum: Object.values(TicketStatus) })
  status!: TicketStatus;

  @ApiProperty({ nullable: true })
  qrValue!: string | null;

  @ApiProperty({ nullable: true })
  checkedInAt!: string | null;

  @ApiProperty()
  createdAt!: string;
}
