import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';
import {
  Trim,
  TrimLowerCase,
} from '../../common/transformers/string.transformers.js';

export class VerifyEmailDto {
  @ApiProperty({ example: 'ahmad@example.com', maxLength: 255 })
  @TrimLowerCase()
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: '123456', pattern: '^\\d{6}$' })
  @Trim()
  @IsString()
  @Matches(/^\d{6}$/, { message: 'otp must be a 6-digit code' })
  otp!: string;
}
