import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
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
import { EmptyBodyDto } from '../events/dto/empty-body.dto.js';
import { CheckinService } from './checkin.service.js';
import { AssignScannerDto } from './dto/assign-scanner.dto.js';
import {
  RevokeScannerResponseDto,
  ScannerAssignmentViewDto,
} from './dto/checkin-views.dto.js';

@ApiTags('Organization Scanners')
@ApiBearerAuth('access-token')
@Controller('organizations/:organizationId/events/:eventId/scanners')
export class OrgScannersController {
  constructor(private readonly checkinService: CheckinService) {}

  @Get()
  @ApiOperation({
    summary: 'List active and revoked scanner assignments for an event',
  })
  @ApiOkResponse({ type: [ScannerAssignmentViewDto] })
  async listEventScanners(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<ScannerAssignmentViewDto[]>> {
    const result = await this.checkinService.listEventScanners(
      organizationId,
      eventId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Assign an existing active user as scanner for an event',
  })
  @ApiCreatedResponse({ type: ScannerAssignmentViewDto })
  async assignScanner(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Body() dto: AssignScannerDto,
  ): Promise<ApiSuccessEnvelope<ScannerAssignmentViewDto>> {
    const assignment = await this.checkinService.assignScanner(
      organizationId,
      eventId,
      user.id,
      dto,
    );
    return ok(assignment);
  }

  @Post(':assignmentId/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Revoke a scanner assignment (kept as history)',
  })
  @ApiOkResponse({ type: RevokeScannerResponseDto })
  async revokeScanner(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Param('assignmentId', ParseUuidV4Pipe) assignmentId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<RevokeScannerResponseDto>> {
    const revoked = await this.checkinService.revokeScanner(
      organizationId,
      eventId,
      assignmentId,
      user.id,
    );
    return ok(revoked);
  }
}
