import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { parseAllowedOrigins } from '../common/utils/origins.util.js';
import { EmptyBodyDto } from '../events/dto/empty-body.dto.js';
import { OrderDetailDto } from '../orders/dto/order-views.dto.js';
import { MockCallbackDto } from './dto/mock-callback.dto.js';
import { PayOrderResponseDto } from './dto/payment-views.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Payments')
@Controller()
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly configService: ConfigService,
  ) {}

  @ApiBearerAuth('access-token')
  @Get('orders/:orderId')
  @ApiOperation({
    summary:
      'Get customer order, payment status (with 15s throttled check), and issued tickets',
  })
  @ApiOkResponse({ type: OrderDetailDto })
  async getOrderDetails(
    @CurrentUser() user: ActiveUser,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
  ): Promise<ApiSuccessEnvelope<OrderDetailDto>> {
    const data = await this.paymentsService.getCustomerOrderDetailsWithStatusCheck(
      user.id,
      orderId,
    );
    return ok(data);
  }

  @ApiBearerAuth('access-token')
  @Post('orders/:orderId/pay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Initiate payment for a PENDING_PAYMENT order' })
  @ApiOkResponse({ type: PayOrderResponseDto })
  async startPayment(
    @CurrentUser() user: ActiveUser,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<PayOrderResponseDto>> {
    const data = await this.paymentsService.startPayment(user.id, orderId);
    return ok(data);
  }

  @Public()
  @Post('payments/mock/callback')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Signed MockProvider payment result ingress for development & tests',
  })
  async mockCallback(
    @Body() dto: MockCallbackDto,
  ): Promise<
    ApiSuccessEnvelope<{
      merchantReference: string;
      paymentStatus: string | null;
      orderStatus: string | null;
    }>
  > {
    const data = await this.paymentsService.handleMockCallback(dto);
    return ok(data);
  }

  @Public()
  @Post('payments/jazzcash/ipn')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Server-to-server JazzCash IPN callback (HMAC-SHA256 verified)',
  })
  async jazzCashIpn(
    @Req() req: Request,
  ): Promise<
    ApiSuccessEnvelope<{
      merchantReference: string;
      paymentStatus: string | null;
      orderStatus: string | null;
    }>
  > {
    const outcome = await this.paymentsService.handleJazzCashIngress(
      req.body,
      'CALLBACK',
    );
    return ok({
      merchantReference: outcome.merchantReference,
      paymentStatus: outcome.paymentStatus,
      orderStatus: outcome.orderStatus,
    });
  }

  @Public()
  @Post('payments/jazzcash/return')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'JazzCash browser POST return handler: verifies signature server-side before redirecting to frontend order page',
  })
  async jazzCashReturn(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const frontendOrigins = parseAllowedOrigins(
      this.configService.get<string>('frontendUrl', 'http://localhost:5173'),
    );
    const frontendBase = frontendOrigins[0] ?? 'http://localhost:5173';

    try {
      const outcome = await this.paymentsService.handleJazzCashIngress(
        req.body,
        'BROWSER_RETURN',
      );
      res.redirect(
        HttpStatus.SEE_OTHER,
        `${frontendBase}/orders/${outcome.orderId}?payment=returned`,
      );
    } catch {
      res.redirect(
        HttpStatus.SEE_OTHER,
        `${frontendBase}/orders?payment=unverified`,
      );
    }
  }
}
