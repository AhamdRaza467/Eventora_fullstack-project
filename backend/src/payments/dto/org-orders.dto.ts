import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { Trim, TrimToNull } from '../../common/transformers/string.transformers.js';
import { OrderStatus } from '../../orders/orders.enums.js';

export class OrgEventOrdersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: Object.values(OrderStatus) })
  @IsOptional()
  @IsIn(Object.values(OrderStatus))
  status?: OrderStatus;
}

export class OrgNeedsReviewQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: [OrderStatus.REVIEW_REQUIRED, OrderStatus.REFUND_PENDING] })
  @IsOptional()
  @IsIn([OrderStatus.REVIEW_REQUIRED, OrderStatus.REFUND_PENDING])
  status?: typeof OrderStatus.REVIEW_REQUIRED | typeof OrderStatus.REFUND_PENDING;
}

export class MarkRefundedDto {
  @ApiProperty({ example: 'BANK-REF-123456', minLength: 1, maxLength: 100 })
  @Trim()
  @IsString()
  @Length(1, 100)
  refundReference!: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
