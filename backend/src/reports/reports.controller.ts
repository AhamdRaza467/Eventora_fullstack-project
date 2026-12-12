import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import {
  EventBuyerItemDto,
  EventStatsDto,
  OrganizationStatsDto,
} from './dto/report-views.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Organization Reports')
@ApiBearerAuth('access-token')
@Controller('organizations/:organizationId')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('events/:eventId/buyers')
  @ApiOperation({
    summary: 'List read-only ticket buyers and attendance status for an event',
  })
  @ApiOkResponse({ type: [EventBuyerItemDto] })
  async listEventBuyers(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<EventBuyerItemDto[]>> {
    const result = await this.reportsService.listEventBuyers(
      organizationId,
      eventId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Get('events/:eventId/stats')
  @ApiOperation({
    summary: 'Get revenue, ticket sales, and attendance metrics for an event',
  })
  @ApiOkResponse({ type: EventStatsDto })
  async getEventStats(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
  ): Promise<ApiSuccessEnvelope<EventStatsDto>> {
    const data = await this.reportsService.getEventStats(
      organizationId,
      eventId,
      user.id,
    );
    return ok(data);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Get aggregated revenue, sales, and attendance metrics for an organization',
  })
  @ApiOkResponse({ type: OrganizationStatsDto })
  async getOrganizationStats(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
  ): Promise<ApiSuccessEnvelope<OrganizationStatsDto>> {
    const data = await this.reportsService.getOrganizationStats(
      organizationId,
      user.id,
    );
    return ok(data);
  }
}
