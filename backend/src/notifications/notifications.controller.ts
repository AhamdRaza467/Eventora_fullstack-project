import { Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import {
  MarkAllReadDto,
  NotificationDto,
  UnreadCountDto,
} from './dto/notification-views.dto.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('Notifications')
@ApiBearerAuth('access-token')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List authenticated user notifications (newest first)' })
  @ApiOkResponse({ type: [NotificationDto] })
  async listNotifications(
    @CurrentUser() user: ActiveUser,
    @Query() query: PaginationQueryDto,
  ): Promise<ApiSuccessEnvelope<NotificationDto[]>> {
    const result = await this.notificationsService.listForUser(
      user.id,
      query.page,
      query.limit,
    );
    return ok(result.items, result.meta);
  }

  // Declared before :notificationId/read per 04-api §2.12 static-route ordering.
  @Get('unread-count')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Get unread notifications count' })
  @ApiOkResponse({ type: UnreadCountDto })
  async getUnreadCount(
    @CurrentUser() user: ActiveUser,
  ): Promise<ApiSuccessEnvelope<UnreadCountDto>> {
    const data = await this.notificationsService.getUnreadCount(user.id);
    return ok(data);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all unread notifications as read' })
  @ApiOkResponse({ type: MarkAllReadDto })
  async markAllRead(
    @CurrentUser() user: ActiveUser,
  ): Promise<ApiSuccessEnvelope<MarkAllReadDto>> {
    const data = await this.notificationsService.markAllRead(user.id);
    return ok(data);
  }

  @Patch(':notificationId/read')
  @ApiOperation({ summary: 'Idempotently mark one notification as read' })
  @ApiOkResponse({ type: NotificationDto })
  async markOneRead(
    @CurrentUser() user: ActiveUser,
    @Param('notificationId', ParseUuidV4Pipe) notificationId: string,
  ): Promise<ApiSuccessEnvelope<NotificationDto>> {
    const data = await this.notificationsService.markOneRead(
      user.id,
      notificationId,
    );
    return ok(data);
  }
}
