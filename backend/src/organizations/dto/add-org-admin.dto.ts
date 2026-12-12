import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';
import { TrimLowerCase } from '../../common/transformers/string.transformers.js';

export class AddOrgAdminDto {
  @ApiProperty({ example: 'member@example.com', maxLength: 255 })
  @TrimLowerCase()
  @IsEmail()
  @MaxLength(255)
  email!: string;
}
