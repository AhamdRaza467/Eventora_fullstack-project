import { Controller, Get, Param, Query } from '@nestjs/common';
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
import { ListTicketsQueryDto } from './dto/list-tickets-query.dto.js';
import { TicketDto } from './dto/ticket-views.dto.js';
import { TicketsService } from './tickets.service.js';

@ApiTags('Tickets')
@ApiBearerAuth('access-token')
@Controller('tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Get()
  @ApiOperation({ summary: 'List tickets purchased by the authenticated user' })
  @ApiOkResponse({ type: [TicketDto] })
  async listMyTickets(
    @CurrentUser() user: ActiveUser,
    @Query() query: ListTicketsQueryDto,
  ): Promise<ApiSuccessEnvelope<TicketDto[]>> {
    const result = await this.ticketsService.listMyTickets(user.id, query);
    return ok(result.items, result.meta);
  }

  @Get(':ticketId')
  @ApiOperation({ summary: 'Get one ticket owned by the authenticated user' })
  @ApiOkResponse({ type: TicketDto })
  async getMyTicket(
    @CurrentUser() user: ActiveUser,
    @Param('ticketId', ParseUuidV4Pipe) ticketId: string,
  ): Promise<ApiSuccessEnvelope<TicketDto>> {
    const data = await this.ticketsService.getMyTicket(user.id, ticketId);
    return ok(data);
  }
}
