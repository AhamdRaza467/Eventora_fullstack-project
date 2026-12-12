import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard.js';
import { CheckinModule } from './checkin/checkin.module.js';
import { CommonModule } from './common/common.module.js';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard.js';
import configuration from './config/configuration.js';
import { validateEnvironment } from './config/env.validation.js';
import { buildTypeOrmOptions } from './database/typeorm-options.js';
import { EventsModule } from './events/events.module.js';
import { HealthModule } from './health/health.module.js';
import { MailModule } from './mail/mail.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SupportModule } from './support/support.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnvironment,
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 120,
      },
    ]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const databaseUrl = configService.get<string>('database.url', '');
        const nodeEnv = configService.get<string>('nodeEnv', 'development');
        if (!databaseUrl) {
          throw new Error(
            'DATABASE_URL is not set. Copy .env.example to .env and configure PostgreSQL.',
          );
        }
        return {
          ...buildTypeOrmOptions(databaseUrl, nodeEnv, { forCli: false }),
          autoLoadEntities: true,
        };
      },
    }),
    CommonModule,
    HealthModule,
    MailModule,
    UsersModule,
    AuthModule,
    OrganizationsModule,
    NotificationsModule,
    EventsModule,
    OrdersModule,
    TicketsModule,
    PaymentsModule,
    CheckinModule,
    ReportsModule,
    SupportModule,
    AdminModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
  ],
})
export class AppModule {}
