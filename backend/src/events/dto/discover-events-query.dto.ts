import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { TrimToNull } from '../../common/transformers/string.transformers.js';
import { EventCategory, ISO8601_WITH_TZ_REGEX } from '../events.enums.js';

export class DiscoverEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Case-insensitive title search (1-100 chars)',
    minLength: 1,
    maxLength: 100,
  })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_, v: unknown) => v !== null && v !== undefined)
  @IsString()
  @Length(1, 100)
  q?: string | null;

  @ApiPropertyOptional({ enum: Object.values(EventCategory) })
  @IsOptional()
  @IsIn(Object.values(EventCategory))
  category?: EventCategory;

  @ApiPropertyOptional({
    example: '2027-01-01T00:00:00.000Z',
    description: 'ISO 8601 timestamp with timezone (inclusive lower bound)',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(ISO8601_WITH_TZ_REGEX, {
    message: 'fromDate must be an ISO 8601 timestamp with a timezone offset',
  })
  fromDate?: string;

  @ApiPropertyOptional({
    example: '2027-02-01T00:00:00.000Z',
    description: 'ISO 8601 timestamp with timezone (exclusive upper bound)',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(ISO8601_WITH_TZ_REGEX, {
    message: 'toDate must be an ISO 8601 timestamp with a timezone offset',
  })
  toDate?: string;
}
