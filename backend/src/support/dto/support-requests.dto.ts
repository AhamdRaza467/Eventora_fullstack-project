import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { Trim } from '../../common/transformers/string.transformers.js';
import { ConversationStatus } from '../support.enums.js';

export class StartConversationDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  organizationId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  orderId?: string;

  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @Trim()
  @IsString()
  @Length(1, 1000)
  message!: string;
}

export class OrgInboxQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: Object.values(ConversationStatus) })
  @IsOptional()
  @IsIn(Object.values(ConversationStatus))
  status?: ConversationStatus;
}

export class ListMessagesQueryDto {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  after?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  before?: string;
}

export class SendMessageDto {
  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @Trim()
  @IsString()
  @Length(1, 1000)
  body!: string;
}

export class UpdateConversationStatusDto {
  @ApiProperty({
    enum: [ConversationStatus.IN_PROGRESS, ConversationStatus.RESOLVED],
  })
  @IsIn([ConversationStatus.IN_PROGRESS, ConversationStatus.RESOLVED])
  status!: typeof ConversationStatus.IN_PROGRESS | typeof ConversationStatus.RESOLVED;
}
