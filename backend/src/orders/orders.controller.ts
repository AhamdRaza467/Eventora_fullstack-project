import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { EmptyBodyDto } from '../events/dto/empty-body.dto.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto.js';
import {
  CheckoutOrderDto,
  OrderDetailDto,
  OrderListItemDto,
} from './dto/order-views.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('Orders')
@ApiBearerAuth('access-token')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Create a checkout order (or reuse an active pending order)',
  })
  @ApiCreatedResponse({ type: CheckoutOrderDto })
  @ApiOkResponse({ type: CheckoutOrderDto })
  async createOrder(
    @CurrentUser() user: ActiveUser,
    @Body() dto: CreateOrderDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiSuccessEnvelope<CheckoutOrderDto>> {
    const result = await this.ordersService.createCheckoutOrder(user.id, dto);
    res.status(result.reused ? HttpStatus.OK : HttpStatus.CREATED);
    return ok(result.order);
  }

  @Get()
  @ApiOperation({ summary: 'List orders for the authenticated customer' })
  @ApiOkResponse({ type: [OrderListItemDto] })
  async listMyOrders(
    @CurrentUser() user: ActiveUser,
    @Query() query: ListOrdersQueryDto,
  ): Promise<ApiSuccessEnvelope<OrderListItemDto[]>> {
    const result = await this.ordersService.listMyOrders(user.id, query);
    return ok(result.items, result.meta);
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Safely abandon an unpaid PENDING_PAYMENT order when no payment attempt exists',
  })
  @ApiOkResponse({ type: OrderDetailDto })
  async cancelPendingOrder(
    @CurrentUser() user: ActiveUser,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<OrderDetailDto>> {
    const data = await this.ordersService.cancelUnpaidPendingOrder(
      user.id,
      orderId,
    );
    return ok(data);
  }
}
