import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  Trim,
  TrimLowerCase,
  TrimToNull,
} from '../../common/transformers/string.transformers.js';

export const ORG_SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class CreateOrganizationDto {
  @ApiProperty({ example: 'Computer Science Society', minLength: 2, maxLength: 120 })
  @Trim()
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiProperty({
    example: 'computer-science-society',
    minLength: 3,
    maxLength: 50,
    pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
  })
  @TrimLowerCase()
  @IsString()
  @Length(3, 50)
  @Matches(ORG_SLUG_REGEX, {
    message: 'slug must use lowercase letters, digits, and single hyphens',
  })
  slug!: string;

  @ApiPropertyOptional({
    example: 'Student-led technology events.',
    maxLength: 2000,
    nullable: true,
  })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}
