import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { OrganizationStatus } from '../../organizations/organizations.enums.js';

export class AdminOrganizationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: Object.values(OrganizationStatus) })
  @IsOptional()
  @IsIn(Object.values(OrganizationStatus))
  status?: OrganizationStatus;
}
