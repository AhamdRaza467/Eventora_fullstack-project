import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Trim, TrimToNull } from '../../common/transformers/string.transformers.js';
import {
  EVENT_COVER_URL_REGEX,
  EventCategory,
  ISO8601_WITH_TZ_REGEX,
  MAX_EVENT_CAPACITY,
} from '../events.enums.js';

export class CreateEventDto {
  @ApiProperty({ example: 'Developer Summit', minLength: 3, maxLength: 150 })
  @Trim()
  @IsString()
  @Length(3, 150)
  title!: string;

  @ApiProperty({ enum: Object.values(EventCategory), example: EventCategory.TECHNOLOGY })
  @IsIn(Object.values(EventCategory))
  category!: EventCategory;

  @ApiProperty({ example: 'A student technology event.', minLength: 1, maxLength: 5000 })
  @Trim()
  @IsString()
  @Length(1, 5000)
  description!: string;

  @ApiProperty({ example: 'Air University Islamabad', minLength: 1, maxLength: 200 })
  @Trim()
  @IsString()
  @Length(1, 200)
  venue!: string;

  @ApiProperty({ example: '2027-01-15T05:00:00.000Z' })
  @IsISO8601({ strict: true })
  @Matches(ISO8601_WITH_TZ_REGEX, {
    message: 'startTime must be an ISO 8601 timestamp with a timezone offset',
  })
  startTime!: string;

  @ApiProperty({ example: '2027-01-15T12:00:00.000Z' })
  @IsISO8601({ strict: true })
  @Matches(ISO8601_WITH_TZ_REGEX, {
    message: 'endTime must be an ISO 8601 timestamp with a timezone offset',
  })
  endTime!: string;

  @ApiProperty({ example: 500, minimum: 1, maximum: MAX_EVENT_CAPACITY })
  @IsInt()
  @Min(1)
  @Max(MAX_EVENT_CAPACITY)
  capacity!: number;

  @ApiPropertyOptional({
    example: 'https://example.com/event.jpg',
    maxLength: 500,
    nullable: true,
  })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_, v: unknown) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500)
  @Matches(EVENT_COVER_URL_REGEX, {
    message: 'coverImageUrl must start with https:// and contain no spaces',
  })
  coverImageUrl?: string | null;
}
