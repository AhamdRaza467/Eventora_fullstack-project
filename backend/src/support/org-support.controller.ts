import { Controller, Get, Param, Query } from '@nestjs/common';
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
import { OrgInboxQueryDto } from './dto/support-requests.dto.js';
import { OrgConversationViewDto } from './dto/support-views.dto.js';
import { SupportService } from './support.service.js';

@ApiTags('Organization Support Inbox')
@ApiBearerAuth('access-token')
@Controller('organizations/:organizationId/support')
export class OrgSupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get('conversations')
  @ApiOperation({
    summary: 'List organization support inbox conversations sorted by latest activity',
  })
  @ApiOkResponse({ type: [OrgConversationViewDto] })
  async listInbox(
    @CurrentUser() user: ActiveUser,
    @Param('organizationId', ParseUuidV4Pipe) organizationId: string,
    @Query() query: OrgInboxQueryDto,
  ): Promise<ApiSuccessEnvelope<OrgConversationViewDto[]>> {
    const result = await this.supportService.listOrgInbox(
      organizationId,
      user.id,
      query,
    );
    return ok(result.items, result.meta);
  }
}
