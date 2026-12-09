import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule } from './common/common.module.js';
import configuration from './config/configuration.js';
import { validateEnvironment } from './config/env.validation.js';
import { buildTypeOrmOptions } from './database/typeorm-options.js';
import { HealthModule } from './health/health.module.js';
import { MailModule } from './mail/mail.module.js';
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
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
