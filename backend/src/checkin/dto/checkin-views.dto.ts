import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EventStatus } from '../../events/events.enums.js';
import {
  CheckinScanResult,
  ScannerAssignmentStatus,
} from '../checkin.enums.js';

export class ScannerEventSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  venue!: string;

  @ApiProperty()
  startTime!: string;

  @ApiProperty()
  endTime!: string;

  @ApiProperty({ enum: Object.values(EventStatus) })
  status!: EventStatus;
}

export class ScannerAssignedEventDto {
  @ApiProperty({ format: 'uuid' })
  assignmentId!: string;

  @ApiProperty()
  organizationName!: string;

  @ApiProperty({ type: ScannerEventSummaryDto })
  event!: ScannerEventSummaryDto;
}

export class ScannerUserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;
}

export class ScannerAssignmentViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ScannerUserSummaryDto })
  user!: ScannerUserSummaryDto;

  @ApiProperty({ enum: Object.values(ScannerAssignmentStatus) })
  status!: ScannerAssignmentStatus;

  @ApiProperty()
  createdAt!: string;

  @ApiPropertyOptional({ nullable: true })
  revokedAt!: string | null;
}

export class RevokeScannerResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(ScannerAssignmentStatus) })
  status!: ScannerAssignmentStatus;

  @ApiProperty()
  revokedAt!: string;
}

export class ScannedTicketSummaryDto {
  @ApiProperty()
  attendeeName!: string;

  @ApiProperty()
  ticketTypeName!: string;

  @ApiPropertyOptional({ nullable: true })
  purchaserRollNumber!: string | null;
}

export class ScanQrResponseDto {
  @ApiProperty({ enum: Object.values(CheckinScanResult) })
  result!: CheckinScanResult;

  @ApiPropertyOptional({ type: ScannedTicketSummaryDto })
  ticket?: ScannedTicketSummaryDto;

  @ApiPropertyOptional()
  checkedInAt?: string;

  @ApiPropertyOptional()
  scannerName?: string;
}
