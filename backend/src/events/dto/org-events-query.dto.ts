import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { EventStatus } from '../events.enums.js';

export class OrgEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: Object.values(EventStatus) })
  @IsOptional()
  @IsIn(Object.values(EventStatus))
  status?: EventStatus;
}
