import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { TicketsModule } from '../tickets/tickets.module.js';
import { OrderRefundEntity } from './entities/order-refund.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import { OrgOrdersController } from './org-orders.controller.js';
import { PaymentsReconciliationService } from './payments-reconciliation.service.js';
import { PaymentsController } from './payments.controller.js';
import { PAYMENT_PROVIDER_TOKEN } from './payments.enums.js';
import { PaymentsService } from './payments.service.js';
import { JazzCashProvider } from './providers/jazzcash.provider.js';
import { MockPaymentProvider } from './providers/mock-payment.provider.js';

@Module({
  imports: [
    OrdersModule,
    TicketsModule,
    EventsModule,
    NotificationsModule,
    TypeOrmModule.forFeature([PaymentEntity, OrderRefundEntity]),
  ],
  controllers: [PaymentsController, OrgOrdersController],
  providers: [
    MockPaymentProvider,
    JazzCashProvider,
    {
      provide: PAYMENT_PROVIDER_TOKEN,
      inject: [ConfigService, MockPaymentProvider, JazzCashProvider],
      useFactory: (
        configService: ConfigService,
        mockProvider: MockPaymentProvider,
        jazzCashProvider: JazzCashProvider,
      ) =>
        configService.get<string>('payment.provider') === 'jazzcash'
          ? jazzCashProvider
          : mockProvider,
    },
    PaymentsService,
    PaymentsReconciliationService,
  ],
  exports: [PaymentsService, MockPaymentProvider, JazzCashProvider],
})
export class PaymentsModule {}
