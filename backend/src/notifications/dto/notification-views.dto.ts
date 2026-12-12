import { ApiProperty } from '@nestjs/swagger';
import {
  NotificationRefType,
  NotificationType,
} from '../notifications.enums.js';

export class NotificationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(NotificationType) })
  type!: NotificationType;

  @ApiProperty({ example: 'Your tickets are ready' })
  title!: string;

  @ApiProperty({ example: 'Your tickets for Developer Summit have been issued.' })
  body!: string;

  @ApiProperty({
    enum: Object.values(NotificationRefType),
    nullable: true,
    type: String,
  })
  refType!: NotificationRefType | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  refId!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class UnreadCountDto {
  @ApiProperty({ example: 3 })
  unreadCount!: number;
}

export class MarkAllReadDto {
  @ApiProperty({ example: 5 })
  updatedCount!: number;
}
