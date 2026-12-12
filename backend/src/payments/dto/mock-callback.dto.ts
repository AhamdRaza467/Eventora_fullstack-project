import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim, TrimToNull } from '../../common/transformers/string.transformers.js';

export class MockCallbackDto {
  @ApiProperty()
  @Trim()
  @IsString()
  @Length(1, 64)
  merchantRef!: string;

  @ApiProperty({ enum: ['SUCCESSFUL', 'PENDING', 'FAILED', 'EXPIRED'] })
  @IsIn(['SUCCESSFUL', 'PENDING', 'FAILED', 'EXPIRED'])
  outcome!: 'SUCCESSFUL' | 'PENDING' | 'FAILED' | 'EXPIRED';

  @ApiProperty({ example: 150000 })
  @IsInt()
  @Min(1)
  amountPaisa!: number;

  @ApiProperty({ example: 'PKR' })
  @Trim()
  @IsString()
  @Length(3, 10)
  currency!: string;

  @ApiProperty()
  @Trim()
  @IsString()
  @Length(1, 200)
  sig!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601({ strict: true })
  providerPaidAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(100)
  providerReference?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(255)
  providerMessage?: string | null;
}
