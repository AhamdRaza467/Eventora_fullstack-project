import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import type {
  MarkAllReadDto,
  NotificationDto,
  UnreadCountDto,
} from './dto/notification-views.dto.js';
import {
  NotificationRefType,
  NotificationType,
} from './notifications.enums.js';

export interface NotificationCreateInput {
  type: NotificationType;
  title: string;
  body: string;
  refType?: NotificationRefType | null;
  refId?: string | null;
}

interface NotificationRow {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  ref_type: NotificationRefType | null;
  ref_id: string | null;
  read_at: Date | null;
  created_at: Date;
}

const BULK_INSERT_CHUNK_SIZE = 1000;

function toNotificationDto(row: NotificationRow): NotificationDto {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    refType: row.ref_type,
    refId: row.ref_id,
    readAt: row.read_at ? row.read_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async listForUser(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ items: NotificationDto[]; meta: PaginationMeta }> {
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.notifications
        WHERE user_id = $1`,
      [userId],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT id, type, title, body, ref_type, ref_id, read_at, created_at
         FROM public.notifications
        WHERE user_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    )) as NotificationRow[];

    return {
      items: rows.map(toNotificationDto),
      meta: { page, limit, total },
    };
  }

  async getUnreadCount(userId: string): Promise<UnreadCountDto> {
    const rows = (await this.dataSource.query(
      `SELECT count(*)::int AS cnt
         FROM public.notifications
        WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    )) as Array<{ cnt: number }>;

    return { unreadCount: rows[0]?.cnt ?? 0 };
  }

  async markOneRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationDto> {
    const [rows] = (await this.dataSource.query(
      `UPDATE public.notifications
          SET read_at = COALESCE(read_at, now())
        WHERE id = $1 AND user_id = $2
      RETURNING id, type, title, body, ref_type, ref_id, read_at, created_at`,
      [notificationId, userId],
    )) as [NotificationRow[], number];

    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOTIFICATION_NOT_FOUND,
        'Notification not found.',
      );
    }

    return toNotificationDto(row);
  }

  async markAllRead(userId: string): Promise<MarkAllReadDto> {
    const [, affected] = (await this.dataSource.query(
      `UPDATE public.notifications
          SET read_at = now()
        WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    )) as [unknown[], number];

    return { updatedCount: affected ?? 0 };
  }

  /**
   * Best-effort post-commit notification fan-out (02 F12).
   * Logs failures safely without throwing or rolling back caller transactions.
   */
  async notifyUsers(
    userIds: readonly string[],
    input: NotificationCreateInput,
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return;
    }

    const refType = input.refType ?? null;
    const refId = refType ? (input.refId ?? null) : null;

    try {
      for (let i = 0; i < uniqueIds.length; i += BULK_INSERT_CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + BULK_INSERT_CHUNK_SIZE);
        await this.dataSource.query(
          `INSERT INTO public.notifications (user_id, type, title, body, ref_type, ref_id)
           SELECT unnest($1::uuid[]), $2, $3, $4, $5, $6`,
          [chunk, input.type, input.title, input.body, refType, refId],
        );
      }
    } catch (error) {
      const errName = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Failed to create notifications (${input.type}, ${errName})`,
      );
    }
  }

  async notifyOrgAdmins(
    organizationId: string,
    input: NotificationCreateInput,
    excludeUserId?: string,
  ): Promise<void> {
    try {
      const adminIds =
        await this.organizationsService.getOrgAdminUserIds(organizationId);
      const recipients = excludeUserId
        ? adminIds.filter((id) => id !== excludeUserId)
        : adminIds;
      await this.notifyUsers(recipients, input);
    } catch (error) {
      const errName = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Failed to resolve organization admins for notification (${input.type}, ${errName})`,
      );
    }
  }
}
