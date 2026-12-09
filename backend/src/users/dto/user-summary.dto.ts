import { ApiProperty } from '@nestjs/swagger';
import { UserStatus } from '../users.enums.js';

export class UserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ahmad' })
  name!: string;

  @ApiProperty({ example: 'ahmad@example.com' })
  email!: string;

  @ApiProperty({ example: 'BCS-123', nullable: true, type: String })
  rollNumber!: string | null;

  @ApiProperty({ enum: Object.values(UserStatus), example: UserStatus.ACTIVE })
  status!: UserStatus;

  @ApiProperty({ example: false })
  isSuperAdmin!: boolean;
}
