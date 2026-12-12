import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator.js';
import { ok, type ApiSuccessEnvelope } from '../common/interfaces/api-response.interface.js';

@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Service health check' })
  @ApiOkResponse({
    description: 'Service is healthy.',
    schema: {
      example: { data: { status: 'ok' } },
    },
  })
  getHealth(): ApiSuccessEnvelope<{ status: string }> {
    return ok({ status: 'ok' });
  }
}
