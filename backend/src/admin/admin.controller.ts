import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { AdminOrganizationItemDto } from '../organizations/dto/organization-views.dto.js';
import { OrganizationStatus } from '../organizations/organizations.enums.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { AdminOrganizationsQueryDto } from './dto/admin-organizations-query.dto.js';
import { SuperAdminGuard } from './guards/super-admin.guard.js';

@ApiTags('Admin')
@ApiBearerAuth('access-token')
@UseGuards(SuperAdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get('organizations')
  @ApiOperation({ summary: 'List all organizations for Super Admin' })
  @ApiOkResponse({ type: [AdminOrganizationItemDto] })
  async listOrganizations(
    @Query() query: AdminOrganizationsQueryDto,
  ): Promise<ApiSuccessEnvelope<AdminOrganizationItemDto[]>> {
    const result = await this.organizationsService.listAllForAdmin(
      query.page,
      query.limit,
      query.status,
    );
    return ok(result.items, result.meta);
  }

  @Post('organizations/:organizationId/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Suspend an active organization (Super Admin)' })
  @ApiOkResponse({ type: AdminOrganizationItemDto })
  async suspendOrganization(
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
  ): Promise<ApiSuccessEnvelope<AdminOrganizationItemDto>> {
    const org = await this.organizationsService.setOrganizationStatus(
      organizationId,
      OrganizationStatus.ACTIVE,
      OrganizationStatus.SUSPENDED,
    );
    return ok(org);
  }

  @Post('organizations/:organizationId/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reactivate a suspended organization (Super Admin)' })
  @ApiOkResponse({ type: AdminOrganizationItemDto })
  async reactivateOrganization(
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
  ): Promise<ApiSuccessEnvelope<AdminOrganizationItemDto>> {
    const org = await this.organizationsService.setOrganizationStatus(
      organizationId,
      OrganizationStatus.SUSPENDED,
      OrganizationStatus.ACTIVE,
    );
    return ok(org);
  }
}
