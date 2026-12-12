import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { TicketEntity } from './entities/ticket.entity.js';
import { EventCancellationController } from './event-cancellation.controller.js';
import { QrCredentialService } from './qr-credential.service.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [
    EventsModule,
    OrdersModule,
    NotificationsModule,
    TypeOrmModule.forFeature([TicketEntity]),
  ],
  controllers: [TicketsController, EventCancellationController],
  providers: [QrCredentialService, TicketsService],
  exports: [QrCredentialService, TicketsService],
})
export class TicketsModule {}
