import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { EmptyBodyDto } from '../events/dto/empty-body.dto.js';
import { OrganizationEventViewDto } from '../events/dto/event-views.dto.js';
import { TicketsService } from './tickets.service.js';

@ApiTags('Organization Events')
@ApiBearerAuth('access-token')
@Controller('organizations/:organizationId/events')
export class EventCancellationController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post(':eventId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a published event and void all issued tickets atomically',
  })
  @ApiOkResponse({ type: OrganizationEventViewDto })
  async cancelEvent(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<OrganizationEventViewDto>> {
    const data = await this.ticketsService.cancelEventWithVoiding(
      organizationId,
      eventId,
      user.id,
    );
    return ok(data);
  }
}
