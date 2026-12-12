import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { TicketsModule } from '../tickets/tickets.module.js';
import { UsersModule } from '../users/users.module.js';
import { CheckinController } from './checkin.controller.js';
import { CheckinService } from './checkin.service.js';
import { ScannerAssignmentEntity } from './entities/scanner-assignment.entity.js';
import { OrgScannersController } from './org-scanners.controller.js';
import { ScannerController } from './scanner.controller.js';

@Module({
  imports: [
    TicketsModule,
    EventsModule,
    OrganizationsModule,
    UsersModule,
    NotificationsModule,
    TypeOrmModule.forFeature([ScannerAssignmentEntity]),
  ],
  controllers: [ScannerController, CheckinController, OrgScannersController],
  providers: [CheckinService],
  exports: [CheckinService],
})
export class CheckinModule {}
