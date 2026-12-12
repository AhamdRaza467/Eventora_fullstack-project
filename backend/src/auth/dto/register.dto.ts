import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import {
  Trim,
  TrimLowerCase,
  TrimToNull,
} from '../../common/transformers/string.transformers.js';
import { IsUtf8ByteLength } from '../../common/validators/is-utf8-byte-length.validator.js';

export class RegisterDto {
  @ApiProperty({ example: 'Ahmad', minLength: 2, maxLength: 100 })
  @Trim()
  @IsString()
  @Length(2, 100)
  name!: string;

  @ApiProperty({ example: 'ahmad@example.com', maxLength: 255 })
  @TrimLowerCase()
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: 'correct horse battery', minLength: 8, maxLength: 72 })
  @IsString()
  @IsUtf8ByteLength(8, 72)
  password!: string;

  @ApiPropertyOptional({ example: 'BCS-123', maxLength: 30, nullable: true })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(30)
  rollNumber?: string | null;
}
