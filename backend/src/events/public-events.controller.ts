import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { DiscoverEventsQueryDto } from './dto/discover-events-query.dto.js';
import {
  PublicEventDetailDto,
  PublicEventListItemDto,
} from './dto/event-views.dto.js';
import { EventsService } from './events.service.js';

@ApiTags('Public Events')
@Public()
@Controller('events')
export class PublicEventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  @ApiOperation({
    summary: 'Discover published events with title search, category, and date filters',
  })
  @ApiOkResponse({ type: [PublicEventListItemDto] })
  async discoverEvents(
    @Query() query: DiscoverEventsQueryDto,
  ): Promise<ApiSuccessEnvelope<PublicEventListItemDto[]>> {
    const result = await this.eventsService.discoverPublicEvents(query);
    return ok(result.items, result.meta);
  }

  @Get(':eventId')
  @ApiOperation({ summary: 'View public details of a published event' })
  @ApiOkResponse({ type: PublicEventDetailDto })
  async getPublicEventDetails(
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
  ): Promise<ApiSuccessEnvelope<PublicEventDetailDto>> {
    const data = await this.eventsService.getPublicEventDetails(eventId);
    return ok(data);
  }
}
