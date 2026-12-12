import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { AddOrgAdminDto } from './dto/add-org-admin.dto.js';
import { CreateOrganizationDto } from './dto/create-organization.dto.js';
import {
  OrganizationAdminMemberDto,
  OrganizationMemberViewDto,
} from './dto/organization-views.dto.js';
import { OrganizationsService } from './organizations.service.js';

@ApiTags('Organizations')
@ApiBearerAuth('access-token')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new organization' })
  @ApiCreatedResponse({ type: OrganizationMemberViewDto })
  async createOrganization(
    @CurrentUser() user: ActiveUser,
    @Body() dto: CreateOrganizationDto,
  ): Promise<ApiSuccessEnvelope<OrganizationMemberViewDto>> {
    const org = await this.organizationsService.createOrganization(user.id, dto);
    return ok(org);
  }

  // Declared before /:organizationId so "me" is never treated as a UUID parameter.
  @Get('me')
  @ApiOperation({ summary: 'List organizations where the caller is an admin' })
  @ApiOkResponse({ type: [OrganizationMemberViewDto] })
  async listMyOrganizations(
    @CurrentUser() user: ActiveUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<OrganizationMemberViewDto[]>> {
    const result = await this.organizationsService.listMyOrganizations(
      user.id,
      query.page,
      query.limit,
    );
    return ok(result.items, result.meta);
  }

  @Get(':organizationId')
  @ApiOperation({ summary: 'Get organization details for a member admin' })
  @ApiOkResponse({ type: OrganizationMemberViewDto })
  async getOrganizationDetails(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
  ): Promise<ApiSuccessEnvelope<OrganizationMemberViewDto>> {
    const org = await this.organizationsService.getMyOrganizationDetails(
      organizationId,
      user.id,
    );
    return ok(org);
  }

  @Get(':organizationId/members')
  @ApiOperation({ summary: 'List organization admins' })
  @ApiOkResponse({ type: [OrganizationAdminMemberDto] })
  async listMembers(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<OrganizationAdminMemberDto[]>> {
    const result = await this.organizationsService.listOrganizationMembers(
      organizationId,
      user.id,
      query.page,
      query.limit,
    );
    return ok(result.items, result.meta);
  }

  @Post(':organizationId/admins')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Add an existing ACTIVE user as organization admin' })
  @ApiCreatedResponse({ type: OrganizationAdminMemberDto })
  @ApiOkResponse({ type: OrganizationAdminMemberDto })
  async addOrgAdmin(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Body() dto: AddOrgAdminDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiSuccessEnvelope<OrganizationAdminMemberDto>> {
    const result = await this.organizationsService.addOrgAdmin(
      organizationId,
      user.id,
      dto.email,
    );
    res.status(result.created ? HttpStatus.CREATED : HttpStatus.OK);
    return ok(result.member);
  }
}
