import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersModule } from '../orders/orders.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { UsersModule } from '../users/users.module.js';
import { SupportConversationEntity } from './entities/support-conversation.entity.js';
import { SupportMessageEntity } from './entities/support-message.entity.js';
import { OrgSupportController } from './org-support.controller.js';
import { SupportController } from './support.controller.js';
import { SupportService } from './support.service.js';

@Module({
  imports: [
    OrganizationsModule,
    OrdersModule,
    PaymentsModule,
    UsersModule,
    TypeOrmModule.forFeature([SupportConversationEntity, SupportMessageEntity]),
  ],
  controllers: [SupportController, OrgSupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
