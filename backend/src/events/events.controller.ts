import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { CreateTicketTypeDto } from './dto/create-ticket-type.dto.js';
import { EmptyBodyDto } from './dto/empty-body.dto.js';
import {
  EventSuccessDto,
  OrganizationEventDetailDto,
  OrganizationEventViewDto,
  OrganizationTicketTypeDto,
} from './dto/event-views.dto.js';
import { OrgEventsQueryDto } from './dto/org-events-query.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { UpdateTicketTypeDto } from './dto/update-ticket-type.dto.js';
import { EventsService } from './events.service.js';

@ApiTags('Organization Events')
@ApiBearerAuth('access-token')
@Controller('organizations/:organizationId/events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  @ApiOperation({ summary: 'List events belonging to an organization' })
  @ApiOkResponse({ type: [OrganizationEventViewDto] })
  async listOrgEvents(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Query() query: OrgEventsQueryDto,
  ): Promise<ApiSuccessEnvelope<OrganizationEventViewDto[]>> {
    const result = await this.eventsService.listOrgEvents(
      organizationId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a draft event for an active organization' })
  @ApiCreatedResponse({ type: OrganizationEventViewDto })
  async createEvent(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Body() dto: CreateEventDto,
  ): Promise<ApiSuccessEnvelope<OrganizationEventViewDto>> {
    const data = await this.eventsService.createDraftEvent(
      organizationId,
      user.id,
      dto,
    );
    return ok(data);
  }

  @Get(':eventId')
  @ApiOperation({ summary: 'Get event details with organization ticket types' })
  @ApiOkResponse({ type: OrganizationEventDetailDto })
  async getEventDetails(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
  ): Promise<ApiSuccessEnvelope<OrganizationEventDetailDto>> {
    const data = await this.eventsService.getOrgEventDetails(
      organizationId,
      eventId,
      user.id,
    );
    return ok(data);
  }

  @Patch(':eventId')
  @ApiOperation({ summary: 'Update a draft or published event' })
  @ApiOkResponse({ type: OrganizationEventViewDto })
  async updateEvent(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ): Promise<ApiSuccessEnvelope<OrganizationEventViewDto>> {
    const data = await this.eventsService.updateEvent(
      organizationId,
      eventId,
      user.id,
      dto,
    );
    return ok(data);
  }

  @Delete(':eventId')
  @ApiOperation({ summary: 'Delete a draft event without ticket types' })
  @ApiOkResponse({ type: EventSuccessDto })
  async deleteDraftEvent(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
  ): Promise<ApiSuccessEnvelope<EventSuccessDto>> {
    const data = await this.eventsService.deleteDraftEvent(
      organizationId,
      eventId,
      user.id,
    );
    return ok(data);
  }

  @Post(':eventId/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Publish a draft event after validating preconditions' })
  @ApiOkResponse({ type: OrganizationEventViewDto })
  async publishEvent(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<OrganizationEventViewDto>> {
    const data = await this.eventsService.publishEvent(
      organizationId,
      eventId,
      user.id,
    );
    return ok(data);
  }

  @Post(':eventId/ticket-types')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a ticket type for an event' })
  @ApiCreatedResponse({ type: OrganizationTicketTypeDto })
  async createTicketType(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Body() dto: CreateTicketTypeDto,
  ): Promise<ApiSuccessEnvelope<OrganizationTicketTypeDto>> {
    const data = await this.eventsService.createTicketType(
      organizationId,
      eventId,
      user.id,
      dto,
    );
    return ok(data);
  }

  @Patch(':eventId/ticket-types/:ticketTypeId')
  @ApiOperation({ summary: 'Update a ticket type of an event' })
  @ApiOkResponse({ type: OrganizationTicketTypeDto })
  async updateTicketType(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Param('ticketTypeId', ParseUuidV4Pipe) ticketTypeId: string,
    @Body() dto: UpdateTicketTypeDto,
  ): Promise<ApiSuccessEnvelope<OrganizationTicketTypeDto>> {
    const data = await this.eventsService.updateTicketType(
      organizationId,
      eventId,
      ticketTypeId,
      user.id,
      dto,
    );
    return ok(data);
  }

  @Delete(':eventId/ticket-types/:ticketTypeId')
  @ApiOperation({ summary: 'Delete an unsold ticket type of an event' })
  @ApiOkResponse({ type: EventSuccessDto })
  async deleteTicketType(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Param('ticketTypeId', ParseUuidV4Pipe) ticketTypeId: string,
  ): Promise<ApiSuccessEnvelope<EventSuccessDto>> {
    const data = await this.eventsService.deleteTicketType(
      organizationId,
      eventId,
      ticketTypeId,
      user.id,
    );
    return ok(data);
  }
}
