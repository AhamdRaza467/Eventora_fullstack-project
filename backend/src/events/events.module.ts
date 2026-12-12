import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { EventEntity } from './entities/event.entity.js';
import { TicketTypeEntity } from './entities/ticket-type.entity.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';
import { PublicEventsController } from './public-events.controller.js';

@Module({
  imports: [
    OrganizationsModule,
    NotificationsModule,
    TypeOrmModule.forFeature([EventEntity, TicketTypeEntity]),
  ],
  controllers: [PublicEventsController, EventsController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
