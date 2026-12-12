import { Controller, Get, type INestApplication, Param, Query } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Throttle } from '@nestjs/throttler';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { Public } from '../src/common/decorators/public.decorator.js';
import { PaginationQueryDto } from '../src/common/dto/pagination-query.dto.js';
import { ok } from '../src/common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../src/common/pipes/parse-uuid-v4.pipe.js';
import { configureApp } from '../src/common/setup-app.js';

@Public()
@Controller('foundation-probe')
class FoundationProbeController {
  @Get('items')
  listItems(@Query() query: PaginationQueryDto) {
    return ok({ items: [] }, { page: query.page, limit: query.limit, total: 0 });
  }

  @Get('items/:id')
  getItem(@Param('id', ParseUuidV4Pipe) id: string) {
    return ok({ id });
  }

  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @Get('limited')
  limitedRoute() {
    return ok({ limited: false });
  }
}

describe('AppModule HTTP & DB Boot (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [FoundationProbeController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  it('boots AppModule connected to eventora_test as eventora_app', async () => {
    const rows = (await dataSource.query(
      'SELECT current_database() AS db, current_user AS usr',
    )) as Array<{ db: string; usr: string }>;

    expect(rows[0]).toEqual({
      db: 'eventora_test',
      usr: 'eventora_app',
    });
    expect(dataSource.options.synchronize).toBe(false);
  });

  it('GET /api/v1/health returns { data: { status: "ok" } }', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toEqual({ data: { status: 'ok' } });
  });

  it('maps unregistered routes to 404 NOT_FOUND', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/nonexistent-route')
      .expect(404);

    expect(response.body).toMatchObject({
      statusCode: 404,
      error: 'NOT_FOUND',
    });
  });

  it('applies pagination defaults and rejects invalid bounds and unknown query params', async () => {
    const defaults = await request(app.getHttpServer())
      .get('/api/v1/foundation-probe/items')
      .expect(200);
    expect(defaults.body).toEqual({
      data: { items: [] },
      meta: { page: 1, limit: 20, total: 0 },
    });

    const invalidPage = await request(app.getHttpServer())
      .get('/api/v1/foundation-probe/items?page=0')
      .expect(400);
    expect(invalidPage.body).toMatchObject({
      statusCode: 400,
      error: 'VALIDATION_FAILED',
    });

    const invalidLimit = await request(app.getHttpServer())
      .get('/api/v1/foundation-probe/items?limit=101')
      .expect(400);
    expect(invalidLimit.body).toMatchObject({
      statusCode: 400,
      error: 'VALIDATION_FAILED',
    });

    const unexpected = await request(app.getHttpServer())
      .get('/api/v1/foundation-probe/items?unexpected=1')
      .expect(400);
    expect(unexpected.body).toMatchObject({
      statusCode: 400,
      error: 'VALIDATION_FAILED',
    });
  });

  it('rejects malformed UUID path parameters with 400 VALIDATION_FAILED', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/foundation-probe/items/not-a-uuid')
      .expect(400);

    expect(response.body).toEqual({
      statusCode: 400,
      error: 'VALIDATION_FAILED',
      message: 'Invalid UUID identifier.',
    });
  });

  it('accepts valid UUID v4 path parameters', async () => {
    const validId = '550e8400-e29b-41d4-a716-446655440000';
    const response = await request(app.getHttpServer())
      .get(`/api/v1/foundation-probe/items/${validId}`)
      .expect(200);

    expect(response.body).toEqual({ data: { id: validId } });
  });

  it('enforces @Throttle limits with 429 RATE_LIMITED and Retry-After header', async () => {
    await request(app.getHttpServer()).get('/api/v1/foundation-probe/limited').expect(200);
    await request(app.getHttpServer()).get('/api/v1/foundation-probe/limited').expect(200);

    const limited = await request(app.getHttpServer())
      .get('/api/v1/foundation-probe/limited')
      .expect(429);

    expect(limited.headers['retry-after']).toBeDefined();
    expect(limited.body).toEqual({
      statusCode: 429,
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    });
  });
});
