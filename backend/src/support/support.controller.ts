import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
import {
  ListMessagesQueryDto,
  SendMessageDto,
  StartConversationDto,
  UpdateConversationStatusDto,
} from './dto/support-requests.dto.js';
import {
  CustomerConversationViewDto,
  OrgConversationViewDto,
  SendMessageResponseDto,
  StartConversationResponseDto,
  SupportMessageDto,
} from './dto/support-views.dto.js';
import { SupportService } from './support.service.js';

@ApiTags('Support Conversations')
@ApiBearerAuth('access-token')
@Controller('support/conversations')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Start a new support conversation or append to an active unresolved one',
  })
  @ApiCreatedResponse({ type: StartConversationResponseDto })
  async startOrContinue(
    @CurrentUser() user: ActiveUser,
    @Body() dto: StartConversationDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiSuccessEnvelope<StartConversationResponseDto>> {
    const result = await this.supportService.startOrContinueConversation(
      user.id,
      dto,
    );
    res.status(result.reused ? HttpStatus.OK : HttpStatus.CREATED);
    return ok(result);
  }

  @Get()
  @ApiOperation({ summary: 'List support conversations owned by the current customer' })
  @ApiOkResponse({ type: [CustomerConversationViewDto] })
  async listMyConversations(
    @CurrentUser() user: ActiveUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<CustomerConversationViewDto[]>> {
    const result = await this.supportService.listMyConversations(
      user.id,
      query.page,
      query.limit,
    );
    return ok(result.items, result.meta);
  }

  @Get(':conversationId')
  @ApiOperation({
    summary: 'Get conversation details (customer view or org admin view) and clear unread flag',
  })
  @ApiOkResponse({ type: CustomerConversationViewDto })
  async getConversation(
    @CurrentUser() user: ActiveUser,
    @Param('conversationId', ParseUuidV4Pipe) conversationId: string,
  ): Promise<
    ApiSuccessEnvelope<CustomerConversationViewDto | OrgConversationViewDto>
  > {
    const data = await this.supportService.getConversation(
      conversationId,
      user.id,
    );
    return ok(data);
  }

  @Get(':conversationId/messages')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Fetch keyset-paginated messages (supports after/before polling cursors)',
  })
  @ApiOkResponse({ type: [SupportMessageDto] })
  async listMessages(
    @CurrentUser() user: ActiveUser,
    @Param('conversationId', ParseUuidV4Pipe) conversationId: string,
    @Query() query: ListMessagesQueryDto,
  ): Promise<ApiSuccessEnvelope<SupportMessageDto[]>> {
    const result = await this.supportService.listMessages(
      conversationId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Post(':conversationId/messages')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Send a plain-text support message (reopens RESOLVED conversation on customer reply)',
  })
  @ApiCreatedResponse({ type: SendMessageResponseDto })
  async sendMessage(
    @CurrentUser() user: ActiveUser,
    @Param('conversationId', ParseUuidV4Pipe) conversationId: string,
    @Body() dto: SendMessageDto,
  ): Promise<ApiSuccessEnvelope<SendMessageResponseDto>> {
    const data = await this.supportService.sendMessage(
      conversationId,
      user.id,
      dto,
    );
    return ok(data);
  }

  @Patch(':conversationId/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Update conversation status (IN_PROGRESS or RESOLVED) as organization admin',
  })
  @ApiOkResponse({ type: OrgConversationViewDto })
  async updateStatus(
    @CurrentUser() user: ActiveUser,
    @Param('conversationId', ParseUuidV4Pipe) conversationId: string,
    @Body() dto: UpdateConversationStatusDto,
  ): Promise<ApiSuccessEnvelope<OrgConversationViewDto>> {
    const data = await this.supportService.updateStatus(
      conversationId,
      user.id,
      dto,
    );
    return ok(data);
  }
}
