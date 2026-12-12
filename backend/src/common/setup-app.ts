import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AllExceptionsFilter } from './filters/all-exceptions.filter.js';
import { createAppValidationPipe } from './pipes/app-validation.pipe.js';
import { parseAllowedOrigins } from './utils/origins.util.js';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('nodeEnv', 'development');
  const trustProxy = configService.get<boolean>('trustProxy', false);
  const frontendUrl = configService.get<string>(
    'frontendUrl',
    'http://localhost:5173',
  );

  if (trustProxy) {
    const httpAdapter = app.getHttpAdapter();
    const instance = httpAdapter.getInstance() as { set?: (key: string, val: unknown) => void };
    instance.set?.('trust proxy', 1);
  }

  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());

  const allowedOrigins = parseAllowedOrigins(frontendUrl);

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  });

  app.useGlobalPipes(createAppValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());

  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Eventora API')
      .setDescription('Secure Event Ticketing & QR-Based Verification System (MVP)')
      .setVersion('1.0')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'access-token',
      )
      .addCookieAuth('eventora_refresh')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }
}
