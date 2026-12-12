import { ApiProperty } from '@nestjs/swagger';
import { EventCategory, EventStatus } from '../events.enums.js';

export class EventOrganizationSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;
}

export class PublicTicketTypeDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: 150000 })
  pricePaisa!: number;

  @ApiProperty({ example: 'PKR' })
  currency!: 'PKR';

  @ApiProperty({ example: 175 })
  available!: number;

  @ApiProperty({ nullable: true, example: '2026-12-15T00:00:00.000Z' })
  salesStartAt!: string | null;

  @ApiProperty({ nullable: true, example: '2027-01-14T18:00:00.000Z' })
  salesEndAt!: string | null;
}

export class OrganizationTicketTypeDto extends PublicTicketTypeDto {
  @ApiProperty()
  eventId!: string;

  @ApiProperty({ example: 200 })
  quantity!: number;

  @ApiProperty({ example: 25 })
  sold!: number;
}

export class PublicEventListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: Object.values(EventCategory) })
  category!: EventCategory;

  @ApiProperty()
  startTime!: string;

  @ApiProperty()
  endTime!: string;

  @ApiProperty()
  venue!: string;

  @ApiProperty({ nullable: true })
  coverImageUrl!: string | null;

  @ApiProperty({ example: 150000 })
  fromPricePaisa!: number;

  @ApiProperty({ type: EventOrganizationSummaryDto })
  organization!: EventOrganizationSummaryDto;
}

export class PublicEventDetailDto extends PublicEventListItemDto {
  @ApiProperty()
  description!: string;

  @ApiProperty({ example: 500 })
  capacity!: number;

  @ApiProperty({ type: [PublicTicketTypeDto] })
  ticketTypes!: PublicTicketTypeDto[];
}

export class OrganizationEventViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: Object.values(EventCategory) })
  category!: EventCategory;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  venue!: string;

  @ApiProperty()
  startTime!: string;

  @ApiProperty()
  endTime!: string;

  @ApiProperty({ example: 500 })
  capacity!: number;

  @ApiProperty({ nullable: true })
  coverImageUrl!: string | null;

  @ApiProperty({ enum: Object.values(EventStatus) })
  status!: EventStatus;

  @ApiProperty({ nullable: true })
  publishedAt!: string | null;

  @ApiProperty({ nullable: true })
  cancelledAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class OrganizationEventDetailDto extends OrganizationEventViewDto {
  @ApiProperty({ type: [OrganizationTicketTypeDto] })
  ticketTypes!: OrganizationTicketTypeDto[];
}

export class EventSuccessDto {
  @ApiProperty({ example: true })
  success!: boolean;
}
