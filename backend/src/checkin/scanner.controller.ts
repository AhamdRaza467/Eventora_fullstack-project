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
import { CheckinService } from './checkin.service.js';
import { ScannerAssignedEventDto } from './dto/checkin-views.dto.js';

@ApiTags('Scanner')
@ApiBearerAuth('access-token')
@Controller('scanner')
export class ScannerController {
  constructor(private readonly checkinService: CheckinService) {}

  @Get('events')
  @ApiOperation({
    summary: 'List events with active scanner assignments for the current user',
  })
  @ApiOkResponse({ type: [ScannerAssignedEventDto] })
  async listAssignedEvents(
    @CurrentUser() user: ActiveUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<ScannerAssignedEventDto[]>> {
    const result = await this.checkinService.listMyAssignedEvents(
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Get('events/:eventId')
  @ApiOperation({
    summary: 'Get a single actively assigned scanner event for the current user',
  })
  @ApiOkResponse({ type: ScannerAssignedEventDto })
  async getAssignedEvent(
    @CurrentUser() user: ActiveUser,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
  ): Promise<ApiSuccessEnvelope<ScannerAssignedEventDto>> {
    const item = await this.checkinService.getMyAssignedEventDetails(
      user.id,
      eventId,
    );
    return ok(item);
  }
}
