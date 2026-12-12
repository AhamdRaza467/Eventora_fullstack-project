import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { CheckinService } from './checkin.service.js';
import { ScanQrResponseDto } from './dto/checkin-views.dto.js';
import { ScanQrDto } from './dto/scan-qr.dto.js';

@ApiTags('Check-in')
@ApiBearerAuth('access-token')
@Controller('checkin')
export class CheckinController {
  constructor(private readonly checkinService: CheckinService) {}

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Verify QR credential and atomically check in one ticket online',
  })
  @ApiOkResponse({ type: ScanQrResponseDto })
  async scan(
    @CurrentUser() user: ActiveUser,
    @Body() dto: ScanQrDto,
  ): Promise<ApiSuccessEnvelope<ScanQrResponseDto>> {
    const result = await this.checkinService.scanQr(user.id, dto);
    return ok(result);
  }
}
