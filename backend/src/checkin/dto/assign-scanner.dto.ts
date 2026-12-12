import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';
import { TrimLowerCase } from '../../common/transformers/string.transformers.js';

export class AssignScannerDto {
  @ApiProperty({ example: 'scanner@example.com', maxLength: 255 })
  @TrimLowerCase()
  @IsEmail()
  @MaxLength(255)
  email!: string;
}
