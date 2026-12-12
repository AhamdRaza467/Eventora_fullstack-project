import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';
import { TrimLowerCase } from '../../common/transformers/string.transformers.js';

export class EmailRequestDto {
  @ApiProperty({ example: 'ahmad@example.com', maxLength: 255 })
  @TrimLowerCase()
  @IsEmail()
  @MaxLength(255)
  email!: string;
}

export class ResendVerificationDto extends EmailRequestDto {}

export class ForgotPasswordDto extends EmailRequestDto {}
