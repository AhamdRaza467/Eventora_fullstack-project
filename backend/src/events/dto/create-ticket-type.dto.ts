import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { Trim, TrimToNull } from '../../common/transformers/string.transformers.js';
import {
  ISO8601_WITH_TZ_REGEX,
  MAX_EVENT_CAPACITY,
  MAX_TICKET_PRICE_PAISA,
} from '../events.enums.js';

export class CreateTicketTypeDto {
  @ApiProperty({ example: 'General Admission', minLength: 1, maxLength: 80 })
  @Trim()
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiProperty({ example: 150000, minimum: 1, maximum: MAX_TICKET_PRICE_PAISA })
  @IsInt()
  @Min(1)
  @Max(MAX_TICKET_PRICE_PAISA)
  pricePaisa!: number;

  @ApiProperty({ example: 200, minimum: 1, maximum: MAX_EVENT_CAPACITY })
  @IsInt()
  @Min(1)
  @Max(MAX_EVENT_CAPACITY)
  quantity!: number;

  @ApiPropertyOptional({
    example: '2026-12-15T00:00:00.000Z',
    nullable: true,
  })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_, v: unknown) => v !== null && v !== undefined)
  @IsISO8601({ strict: true })
  @Matches(ISO8601_WITH_TZ_REGEX, {
    message: 'salesStartAt must be an ISO 8601 timestamp with a timezone offset',
  })
  salesStartAt?: string | null;

  @ApiPropertyOptional({
    example: '2027-01-14T18:00:00.000Z',
    nullable: true,
  })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_, v: unknown) => v !== null && v !== undefined)
  @IsISO8601({ strict: true })
  @Matches(ISO8601_WITH_TZ_REGEX, {
    message: 'salesEndAt must be an ISO 8601 timestamp with a timezone offset',
  })
  salesEndAt?: string | null;
}
