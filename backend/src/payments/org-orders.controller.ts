import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { ActiveUser } from '../common/interfaces/active-user.interface.js';
import {
  ok,
  type ApiSuccessEnvelope,
} from '../common/interfaces/api-response.interface.js';
import { ParseUuidV4Pipe } from '../common/pipes/parse-uuid-v4.pipe.js';
import { EmptyBodyDto } from '../events/dto/empty-body.dto.js';
import {
  MarkRefundedDto,
  OrgEventOrdersQueryDto,
  OrgNeedsReviewQueryDto,
} from './dto/org-orders.dto.js';
import { OrgOrderViewDto } from './dto/payment-views.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Organization Orders & Reviews')
@ApiBearerAuth('access-token')
@Controller('organizations/:organizationId')
export class OrgOrdersController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('events/:eventId/orders')
  @ApiOperation({ summary: 'List orders of an organization event' })
  @ApiOkResponse({ type: [OrgOrderViewDto] })
  async listEventOrders(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('eventId', ParseUuidV4Pipe) eventId: string,
    @Query() query: OrgEventOrdersQueryDto,
  ): Promise<ApiSuccessEnvelope<OrgOrderViewDto[]>> {
    const result = await this.paymentsService.listEventOrders(
      organizationId,
      eventId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Get('orders/needs-review')
  @ApiOperation({
    summary: 'List REVIEW_REQUIRED and REFUND_PENDING orders of the organization',
  })
  @ApiOkResponse({ type: [OrgOrderViewDto] })
  async listNeedsReview(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Query() query: OrgNeedsReviewQueryDto,
  ): Promise<ApiSuccessEnvelope<OrgOrderViewDto[]>> {
    const result = await this.paymentsService.listNeedsReviewOrders(
      organizationId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }

  @Post('orders/:orderId/recheck-payment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Re-query payment provider for a REVIEW_REQUIRED order' })
  @ApiOkResponse({ type: OrgOrderViewDto })
  async recheckPayment(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<OrgOrderViewDto>> {
    const data = await this.paymentsService.recheckOrderPayment(
      organizationId,
      orderId,
      user.id,
    );
    return ok(data);
  }

  @Post('orders/:orderId/issue-tickets')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Manually issue tickets for an eligible REVIEW_REQUIRED order',
  })
  @ApiOkResponse({ type: OrgOrderViewDto })
  async issueTickets(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<OrgOrderViewDto>> {
    const data = await this.paymentsService.issueTicketsForReviewOrder(
      organizationId,
      orderId,
      user.id,
    );
    return ok(data);
  }

  @Post('orders/:orderId/start-refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Move a REVIEW_REQUIRED order to REFUND_PENDING' })
  @ApiOkResponse({ type: OrgOrderViewDto })
  async startRefund(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
    @Body() _body: EmptyBodyDto,
  ): Promise<ApiSuccessEnvelope<OrgOrderViewDto>> {
    const data = await this.paymentsService.startManualRefund(
      organizationId,
      orderId,
      user.id,
    );
    return ok(data);
  }

  @Post('orders/:orderId/mark-refunded')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Record external manual refund reference and close order as REFUNDED',
  })
  @ApiOkResponse({ type: OrgOrderViewDto })
  async markRefunded(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Param('orderId', ParseUuidV4Pipe) orderId: string,
    @Body() dto: MarkRefundedDto,
  ): Promise<ApiSuccessEnvelope<OrgOrderViewDto>> {
    const data = await this.paymentsService.markRefundCompleted(
      organizationId,
      orderId,
      user.id,
      dto,
    );
    return ok(data);
  }
}
