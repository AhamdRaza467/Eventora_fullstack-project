import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { PublicOrganizationPageDto } from './dto/organization-views.dto.js';
import { OrganizationsService } from './organizations.service.js';

@ApiTags('Public Organizations')
@Public()
@Controller('public/organizations')
export class PublicOrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get(':slug')
  @ApiOperation({ summary: 'View a public organization profile and its published events' })
  @ApiOkResponse({ type: PublicOrganizationPageDto })
  async getPublicOrganization(
    @Param('slug') slug: string,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<PublicOrganizationPageDto>> {
    const result = await this.organizationsService.getPublicOrganizationBySlug(
      slug,
      query.page,
      query.limit,
    );
    return ok(result.data, result.meta);
  }
}
