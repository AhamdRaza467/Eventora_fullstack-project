import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../common/transformers/string.transformers.js';
import { MAX_ORDER_QUANTITY } from '../orders.enums.js';

export class CreateOrderAttendeeDto {
  @ApiProperty({ example: 'Ali Khan', minLength: 2, maxLength: 100 })
  @Trim()
  @IsString()
  @Length(2, 100)
  name!: string;
}

export class CreateOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  eventId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  ticketTypeId!: string;

  @ApiProperty({ example: 2, minimum: 1, maximum: MAX_ORDER_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_QUANTITY)
  quantity!: number;

  @ApiProperty({ type: [CreateOrderAttendeeDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_QUANTITY)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderAttendeeDto)
  attendees!: CreateOrderAttendeeDto[];
}
