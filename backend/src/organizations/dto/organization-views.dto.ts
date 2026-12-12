import { ApiProperty } from '@nestjs/swagger';
import { OrganizationRole, OrganizationStatus } from '../organizations.enums.js';

export class OrganizationMemberViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Computer Science Society' })
  name!: string;

  @ApiProperty({ example: 'computer-science-society' })
  slug!: string;

  @ApiProperty({ example: 'Student-led technology events.', nullable: true, type: String })
  description!: string | null;

  @ApiProperty({ enum: Object.values(OrganizationStatus), example: OrganizationStatus.ACTIVE })
  status!: OrganizationStatus;

  @ApiProperty({ enum: Object.values(OrganizationRole), example: OrganizationRole.ORG_ADMIN })
  role!: OrganizationRole;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class PublicOrganizationViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Computer Science Society' })
  name!: string;

  @ApiProperty({ example: 'computer-science-society' })
  slug!: string;

  @ApiProperty({ example: 'Student-led technology events.', nullable: true, type: String })
  description!: string | null;
}

export class PublicOrganizationPageDto {
  @ApiProperty({ type: PublicOrganizationViewDto })
  organization!: PublicOrganizationViewDto;

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  events!: unknown[];
}

export class OrganizationAdminUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ahmad' })
  name!: string;

  @ApiProperty({ example: 'ahmad@example.com' })
  email!: string;
}

export class OrganizationAdminMemberDto {
  @ApiProperty({ type: OrganizationAdminUserDto })
  user!: OrganizationAdminUserDto;

  @ApiProperty({ enum: Object.values(OrganizationRole), example: OrganizationRole.ORG_ADMIN })
  role!: OrganizationRole;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class AdminOrganizationItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Computer Science Society' })
  name!: string;

  @ApiProperty({ example: 'computer-science-society' })
  slug!: string;

  @ApiProperty({ enum: Object.values(OrganizationStatus), example: OrganizationStatus.ACTIVE })
  status!: OrganizationStatus;

  @ApiProperty({ example: 0 })
  eventsCount!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}
