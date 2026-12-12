import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type {
  CursorMeta,
  PaginationMeta,
} from '../common/interfaces/api-response.interface.js';
import { OrderStatus, PaymentStatus, ReviewReason } from '../orders/orders.enums.js';
import { OrganizationRole } from '../organizations/organizations.enums.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import {
  ListMessagesQueryDto,
  OrgInboxQueryDto,
  SendMessageDto,
  StartConversationDto,
  UpdateConversationStatusDto,
} from './dto/support-requests.dto.js';
import {
  CustomerConversationViewDto,
  OrgConversationViewDto,
  SendMessageResponseDto,
  StartConversationResponseDto,
  SupportMessageDto,
} from './dto/support-views.dto.js';
import { ConversationStatus, MessageSenderRole } from './support.enums.js';

interface CustomerConversationRow {
  id: string;
  status: ConversationStatus;
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  order_id: string | null;
  order_status: OrderStatus | null;
  last_message_at: Date;
  unread_for_customer: boolean;
  created_at: Date;
}

interface OrgConversationRow {
  id: string;
  status: ConversationStatus;
  customer_id: string;
  customer_name: string;
  order_id: string | null;
  order_status: OrderStatus | null;
  review_reason: ReviewReason | null;
  total_amount_paisa: number | null;
  currency: 'PKR' | null;
  payment_status: PaymentStatus | null;
  merchant_ref: string | null;
  provider_ref: string | null;
  last_message_at: Date;
  unread_for_org: boolean;
  created_at: Date;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: MessageSenderRole;
  body: string;
  created_at: Date;
}

interface ConversationAuthRow {
  id: string;
  customer_id: string;
  organization_id: string;
  order_id: string | null;
  status: ConversationStatus;
}

function isSupportUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const e = error as {
    driverError?: { code?: unknown; constraint?: unknown };
    code?: unknown;
    constraint?: unknown;
  };
  const code = e.driverError?.code ?? e.code;
  const constraint = e.driverError?.constraint ?? e.constraint;
  return (
    code === '23505' &&
    (constraint === 'uq_support_open_with_order' ||
      constraint === 'uq_support_open_without_order')
  );
}

function toCustomerConversationView(
  row: CustomerConversationRow,
): CustomerConversationViewDto {
  return {
    id: row.id,
    status: row.status,
    organization: {
      id: row.organization_id,
      name: row.organization_name,
      slug: row.organization_slug,
    },
    order:
      row.order_id && row.order_status
        ? { id: row.order_id, status: row.order_status }
        : null,
    lastMessageAt: row.last_message_at.toISOString(),
    unread: row.unread_for_customer,
    createdAt: row.created_at.toISOString(),
  };
}

function toOrgConversationView(
  row: OrgConversationRow,
): OrgConversationViewDto {
  return {
    id: row.id,
    status: row.status,
    customer: {
      id: row.customer_id,
      name: row.customer_name,
    },
    order:
      row.order_id && row.order_status && row.total_amount_paisa !== null
        ? {
            id: row.order_id,
            status: row.order_status,
            reviewReason: row.review_reason,
            paymentStatus: row.payment_status,
            amountPaisa: row.total_amount_paisa,
            currency: row.currency ?? 'PKR',
            merchantReference: row.merchant_ref,
            providerReference: row.provider_ref,
          }
        : null,
    lastMessageAt: row.last_message_at.toISOString(),
    unread: row.unread_for_org,
    createdAt: row.created_at.toISOString(),
  };
}

function toMessageDto(row: MessageRow): SupportMessageDto {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    sender: {
      id: row.sender_id,
      name: row.sender_name,
    },
    senderRole: row.sender_role,
    body: row.body,
    createdAt: row.created_at.toISOString(),
  };
}

const CUSTOMER_CONVERSATION_SELECT = `
  SELECT c.id,
         c.status,
         org.id AS organization_id,
         org.name AS organization_name,
         org.slug AS organization_slug,
         o.id AS order_id,
         o.status AS order_status,
         c.last_message_at,
         c.unread_for_customer,
         c.created_at
    FROM public.support_conversations c
    JOIN public.organizations org ON org.id = c.organization_id
    LEFT JOIN public.orders o ON o.id = c.order_id
`;

const ORG_CONVERSATION_SELECT = `
  SELECT c.id,
         c.status,
         cu.id AS customer_id,
         cu.name AS customer_name,
         o.id AS order_id,
         o.status AS order_status,
         o.review_reason,
         o.total_amount_paisa,
         o.currency,
         p.status AS payment_status,
         p.merchant_ref,
         p.provider_ref,
         c.last_message_at,
         c.unread_for_org,
         c.created_at
    FROM public.support_conversations c
    JOIN public.users cu ON cu.id = c.customer_id
    LEFT JOIN public.orders o ON o.id = c.order_id
    LEFT JOIN public.payments p ON p.order_id = o.id
`;

@Injectable()
export class SupportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async startOrContinueConversation(
    customerUserId: string,
    dto: StartConversationDto,
  ): Promise<StartConversationResponseDto> {
    if (!dto.orderId && !dto.organizationId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Either orderId or organizationId must be provided.',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      let resolvedOrgId: string;
      const linkedOrderId = dto.orderId ?? null;

      if (linkedOrderId) {
        const orderRows = (await manager.query(
          `SELECT o.id, e.organization_id
             FROM public.orders o
             JOIN public.events e ON e.id = o.event_id
            WHERE o.id = $1 AND o.user_id = $2`,
          [linkedOrderId, customerUserId],
        )) as Array<{ id: string; organization_id: string }>;

        const orderRow = orderRows[0];
        if (
          !orderRow ||
          (dto.organizationId && dto.organizationId !== orderRow.organization_id)
        ) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.ORDER_NOT_FOUND,
            'Order not found.',
          );
        }
        resolvedOrgId = orderRow.organization_id;
      } else {
        const orgRows = (await manager.query(
          `SELECT id FROM public.organizations WHERE id = $1`,
          [dto.organizationId],
        )) as Array<{ id: string }>;
        if (orgRows.length === 0) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.ORGANIZATION_NOT_FOUND,
            'Organization not found.',
          );
        }
        resolvedOrgId = dto.organizationId!;
      }

      const insertedConvRows = (await manager.query(
        linkedOrderId
          ? `INSERT INTO public.support_conversations (
               customer_id, organization_id, order_id, status, last_message_at, unread_for_org, unread_for_customer
             )
             VALUES ($1, $2, $3, 'OPEN', now(), true, false)
             ON CONFLICT (customer_id, organization_id, order_id)
               WHERE order_id IS NOT NULL AND status <> 'RESOLVED'
             DO NOTHING
             RETURNING id`
          : `INSERT INTO public.support_conversations (
               customer_id, organization_id, order_id, status, last_message_at, unread_for_org, unread_for_customer
             )
             VALUES ($1, $2, NULL, 'OPEN', now(), true, false)
             ON CONFLICT (customer_id, organization_id)
               WHERE order_id IS NULL AND status <> 'RESOLVED'
             DO NOTHING
             RETURNING id`,
        linkedOrderId
          ? [customerUserId, resolvedOrgId, linkedOrderId]
          : [customerUserId, resolvedOrgId],
      )) as Array<{ id: string }>;

      let conversationId = insertedConvRows[0]?.id;
      let reused = false;

      if (!conversationId) {
        reused = true;
        const existingRows = (await manager.query(
          linkedOrderId
            ? `SELECT id
                 FROM public.support_conversations
                WHERE customer_id = $1
                  AND organization_id = $2
                  AND order_id = $3
                  AND status <> 'RESOLVED'
                FOR UPDATE`
            : `SELECT id
                 FROM public.support_conversations
                WHERE customer_id = $1
                  AND organization_id = $2
                  AND order_id IS NULL
                  AND status <> 'RESOLVED'
                FOR UPDATE`,
          linkedOrderId
            ? [customerUserId, resolvedOrgId, linkedOrderId]
            : [customerUserId, resolvedOrgId],
        )) as Array<{ id: string }>;

        const existing = existingRows[0];
        if (!existing) {
          throw new Error('Failed to locate active support conversation.');
        }
        conversationId = existing.id;

        await manager.query(
          `UPDATE public.support_conversations
              SET last_message_at = now(),
                  unread_for_org = true,
                  unread_for_customer = false
            WHERE id = $1`,
          [conversationId],
        );
      }

      const messageDto = await this.insertAndFetchMessage(
        manager,
        conversationId,
        customerUserId,
        MessageSenderRole.CUSTOMER,
        dto.message,
      );

      const conversation = await this.fetchCustomerConversationById(
        manager,
        conversationId,
      );

      return { conversation, message: messageDto, reused };
    });
  }

  async listMyConversations(
    customerUserId: string,
    page: number,
    limit: number,
  ): Promise<{ items: CustomerConversationViewDto[]; meta: PaginationMeta }> {
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.support_conversations
        WHERE customer_id = $1`,
      [customerUserId],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `${CUSTOMER_CONVERSATION_SELECT}
        WHERE c.customer_id = $1
        ORDER BY c.last_message_at DESC, c.id DESC
        LIMIT $2 OFFSET $3`,
      [customerUserId, limit, offset],
    )) as CustomerConversationRow[];

    return {
      items: rows.map(toCustomerConversationView),
      meta: { page, limit, total },
    };
  }

  async listOrgInbox(
    organizationId: string,
    callerUserId: string,
    query: OrgInboxQueryDto,
  ): Promise<{ items: OrgConversationViewDto[]; meta: PaginationMeta }> {
    await this.organizationsService.requireOrgAdmin(organizationId, callerUserId);

    const page = query.page;
    const limit = query.limit;
    const offset = (page - 1) * limit;

    const conditions = ['c.organization_id = $1'];
    const params: unknown[] = [organizationId];
    if (query.status) {
      params.push(query.status);
      conditions.push(`c.status = $${params.length}`);
    }
    const whereSql = conditions.join(' AND ');

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.support_conversations c
        WHERE ${whereSql}`,
      params,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `${ORG_CONVERSATION_SELECT}
        WHERE ${whereSql}
        ORDER BY c.last_message_at DESC, c.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    )) as OrgConversationRow[];

    return {
      items: rows.map(toOrgConversationView),
      meta: { page, limit, total },
    };
  }

  async getConversation(
    conversationId: string,
    callerUserId: string,
  ): Promise<CustomerConversationViewDto | OrgConversationViewDto> {
    return this.dataSource.transaction(async (manager) => {
      const access = await this.resolveParticipantAccess(
        manager,
        conversationId,
        callerUserId,
        false,
      );

      await this.clearViewerUnread(manager, conversationId, access.viewerRole);

      if (access.viewerRole === MessageSenderRole.CUSTOMER) {
        return this.fetchCustomerConversationById(manager, conversationId);
      }
      return this.fetchOrgConversationById(manager, conversationId);
    });
  }

  async listMessages(
    conversationId: string,
    callerUserId: string,
    query: ListMessagesQueryDto,
  ): Promise<{ items: SupportMessageDto[]; meta: CursorMeta }> {
    if (query.after && query.before) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Specify at most one cursor parameter: after or before.',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const access = await this.resolveParticipantAccess(
        manager,
        conversationId,
        callerUserId,
        false,
      );

      await this.clearViewerUnread(manager, conversationId, access.viewerRole);

      const limit = query.limit;

      if (query.after || query.before) {
        const cursorId = query.after ?? query.before;
        const cursorRows = (await manager.query(
          `SELECT id, created_at
             FROM public.support_messages
            WHERE id = $1 AND conversation_id = $2`,
          [cursorId, conversationId],
        )) as Array<{ id: string; created_at: Date }>;

        const cursor = cursorRows[0];
        if (!cursor) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.CONVERSATION_NOT_FOUND,
            'Conversation not found.',
          );
        }

        if (query.after) {
          const rows = (await manager.query(
            `SELECT m.id, m.conversation_id, m.sender_id, u.name AS sender_name,
                    m.sender_role, m.body, m.created_at
               FROM public.support_messages m
               JOIN public.users u ON u.id = m.sender_id
               JOIN public.support_messages cm ON cm.id = $2 AND cm.conversation_id = $1
              WHERE m.conversation_id = $1
                AND (m.created_at, m.id) > (cm.created_at, cm.id)
              ORDER BY m.created_at ASC, m.id ASC
              LIMIT $3`,
            [conversationId, cursor.id, limit + 1],
          )) as MessageRow[];

          const hasMore = rows.length > limit;
          const sliced = hasMore ? rows.slice(0, limit) : rows;
          return {
            items: sliced.map(toMessageDto),
            meta: { limit, hasMore },
          };
        }

        const beforeRows = (await manager.query(
          `SELECT m.id, m.conversation_id, m.sender_id, u.name AS sender_name,
                  m.sender_role, m.body, m.created_at
             FROM public.support_messages m
             JOIN public.users u ON u.id = m.sender_id
             JOIN public.support_messages cm ON cm.id = $2 AND cm.conversation_id = $1
            WHERE m.conversation_id = $1
              AND (m.created_at, m.id) < (cm.created_at, cm.id)
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT $3`,
          [conversationId, cursor.id, limit + 1],
        )) as MessageRow[];

        const hasMore = beforeRows.length > limit;
        const sliced = (hasMore ? beforeRows.slice(0, limit) : beforeRows).reverse();
        return {
          items: sliced.map(toMessageDto),
          meta: { limit, hasMore },
        };
      }

      const latestRows = (await manager.query(
        `SELECT m.id, m.conversation_id, m.sender_id, u.name AS sender_name,
                m.sender_role, m.body, m.created_at
           FROM public.support_messages m
           JOIN public.users u ON u.id = m.sender_id
          WHERE m.conversation_id = $1
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT $2`,
        [conversationId, limit + 1],
      )) as MessageRow[];

      const hasMore = latestRows.length > limit;
      const sliced = (hasMore ? latestRows.slice(0, limit) : latestRows).reverse();
      return {
        items: sliced.map(toMessageDto),
        meta: { limit, hasMore },
      };
    });
  }

  async sendMessage(
    conversationId: string,
    callerUserId: string,
    dto: SendMessageDto,
  ): Promise<SendMessageResponseDto> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const access = await this.resolveParticipantAccess(
          manager,
          conversationId,
          callerUserId,
          true,
        );

        const message = await this.insertAndFetchMessage(
          manager,
          conversationId,
          callerUserId,
          access.viewerRole,
          dto.body,
        );

        let conversationStatus = access.conversation.status;

        if (access.viewerRole === MessageSenderRole.CUSTOMER) {
          const [updatedRows] = (await manager.query(
            `UPDATE public.support_conversations
                SET last_message_at = now(),
                    unread_for_org = true,
                    unread_for_customer = false,
                    status = CASE
                      WHEN status = 'RESOLVED' THEN 'OPEN'
                      ELSE status
                    END
              WHERE id = $1
              RETURNING status`,
            [conversationId],
          )) as [Array<{ status: ConversationStatus }>, number];

          conversationStatus =
            updatedRows[0]?.status ?? ConversationStatus.OPEN;
        } else {
          await manager.query(
            `UPDATE public.support_conversations
                SET last_message_at = now(),
                    unread_for_customer = true,
                    unread_for_org = false
              WHERE id = $1`,
            [conversationId],
          );
        }

        return { message, conversationStatus };
      });
    } catch (error) {
      if (isSupportUniqueConflict(error)) {
        const convRows = (await this.dataSource.query(
          `SELECT customer_id, organization_id, order_id
             FROM public.support_conversations
            WHERE id = $1`,
          [conversationId],
        )) as Array<{
          customer_id: string;
          organization_id: string;
          order_id: string | null;
        }>;
        const conv = convRows[0];
        let activeId: string | undefined;
        if (conv) {
          const activeRows = (await this.dataSource.query(
            conv.order_id
              ? `SELECT id
                   FROM public.support_conversations
                  WHERE customer_id = $1
                    AND organization_id = $2
                    AND order_id = $3
                    AND status <> 'RESOLVED'`
              : `SELECT id
                   FROM public.support_conversations
                  WHERE customer_id = $1
                    AND organization_id = $2
                    AND order_id IS NULL
                    AND status <> 'RESOLVED'`,
            conv.order_id
              ? [conv.customer_id, conv.organization_id, conv.order_id]
              : [conv.customer_id, conv.organization_id],
          )) as Array<{ id: string }>;
          activeId = activeRows[0]?.id;
        }

        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONVERSATION_ALREADY_ACTIVE,
          'Another unresolved conversation already exists for this topic.',
          activeId ? { conversationId: activeId } : undefined,
        );
      }
      throw error;
    }
  }

  async updateStatus(
    conversationId: string,
    callerUserId: string,
    dto: UpdateConversationStatusDto,
  ): Promise<OrgConversationViewDto> {
    return this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, customer_id, organization_id, order_id, status
           FROM public.support_conversations
          WHERE id = $1
          FOR UPDATE`,
        [conversationId],
      )) as ConversationAuthRow[];

      const conversation = rows[0];
      if (!conversation) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.CONVERSATION_NOT_FOUND,
          'Conversation not found.',
        );
      }

      const isAdmin = await this.isCurrentOrgAdmin(
        manager,
        conversation.organization_id,
        callerUserId,
      );
      if (!isAdmin) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.CONVERSATION_NOT_FOUND,
          'Conversation not found.',
        );
      }

      const allowedFromStatuses: ConversationStatus[] =
        dto.status === ConversationStatus.IN_PROGRESS
          ? [ConversationStatus.OPEN]
          : [ConversationStatus.OPEN, ConversationStatus.IN_PROGRESS];

      const [updatedRows] = (await manager.query(
        `UPDATE public.support_conversations
            SET status = $1
          WHERE id = $2 AND status = ANY($3::varchar[])
          RETURNING id`,
        [dto.status, conversationId, allowedFromStatuses],
      )) as [Array<{ id: string }>, number];

      if (updatedRows.length === 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_TRANSITION,
          `Cannot transition conversation from ${conversation.status} to ${dto.status}.`,
        );
      }

      return this.fetchOrgConversationById(manager, conversationId);
    });
  }

  private async resolveParticipantAccess(
    manager: EntityManager,
    conversationId: string,
    callerUserId: string,
    lockForUpdate: boolean,
  ): Promise<{
    conversation: ConversationAuthRow;
    viewerRole: MessageSenderRole;
  }> {
    const rows = (await manager.query(
      `SELECT id, customer_id, organization_id, order_id, status
         FROM public.support_conversations
        WHERE id = $1${lockForUpdate ? '\n        FOR UPDATE' : ''}`,
      [conversationId],
    )) as ConversationAuthRow[];

    const conversation = rows[0];
    if (!conversation) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.CONVERSATION_NOT_FOUND,
        'Conversation not found.',
      );
    }

    if (conversation.customer_id === callerUserId) {
      return { conversation, viewerRole: MessageSenderRole.CUSTOMER };
    }

    const isAdmin = await this.isCurrentOrgAdmin(
      manager,
      conversation.organization_id,
      callerUserId,
    );
    if (isAdmin) {
      return { conversation, viewerRole: MessageSenderRole.ORG_ADMIN };
    }

    throw new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.CONVERSATION_NOT_FOUND,
      'Conversation not found.',
    );
  }

  private async isCurrentOrgAdmin(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<boolean> {
    const memberRows = (await manager.query(
      `SELECT 1
         FROM public.organization_members
        WHERE organization_id = $1 AND user_id = $2 AND role = $3`,
      [organizationId, userId, OrganizationRole.ORG_ADMIN],
    )) as Array<Record<string, unknown>>;
    return memberRows.length > 0;
  }

  private async clearViewerUnread(
    manager: EntityManager,
    conversationId: string,
    viewerRole: MessageSenderRole,
  ): Promise<void> {
    if (viewerRole === MessageSenderRole.CUSTOMER) {
      await manager.query(
        `UPDATE public.support_conversations
            SET unread_for_customer = false
          WHERE id = $1 AND unread_for_customer = true`,
        [conversationId],
      );
    } else {
      await manager.query(
        `UPDATE public.support_conversations
            SET unread_for_org = false
          WHERE id = $1 AND unread_for_org = true`,
        [conversationId],
      );
    }
  }

  private async insertAndFetchMessage(
    manager: EntityManager,
    conversationId: string,
    senderId: string,
    senderRole: MessageSenderRole,
    body: string,
  ): Promise<SupportMessageDto> {
    const insertedRows = (await manager.query(
      `INSERT INTO public.support_messages (conversation_id, sender_id, sender_role, body)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [conversationId, senderId, senderRole, body],
    )) as Array<{ id: string }>;

    const insertedId = insertedRows[0]?.id;
    if (!insertedId) {
      throw new Error('Failed to insert support message.');
    }

    const rows = (await manager.query(
      `SELECT m.id, m.conversation_id, m.sender_id, u.name AS sender_name,
              m.sender_role, m.body, m.created_at
         FROM public.support_messages m
         JOIN public.users u ON u.id = m.sender_id
        WHERE m.id = $1`,
      [insertedId],
    )) as MessageRow[];

    const msg = rows[0];
    if (!msg) {
      throw new Error('Failed to read created support message.');
    }
    return toMessageDto(msg);
  }

  private async fetchCustomerConversationById(
    manager: EntityManager,
    conversationId: string,
  ): Promise<CustomerConversationViewDto> {
    const rows = (await manager.query(
      `${CUSTOMER_CONVERSATION_SELECT}
        WHERE c.id = $1`,
      [conversationId],
    )) as CustomerConversationRow[];
    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.CONVERSATION_NOT_FOUND,
        'Conversation not found.',
      );
    }
    return toCustomerConversationView(row);
  }

  private async fetchOrgConversationById(
    manager: EntityManager,
    conversationId: string,
  ): Promise<OrgConversationViewDto> {
    const rows = (await manager.query(
      `${ORG_CONVERSATION_SELECT}
        WHERE c.id = $1`,
      [conversationId],
    )) as OrgConversationRow[];
    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.CONVERSATION_NOT_FOUND,
        'Conversation not found.',
      );
    }
    return toOrgConversationView(row);
  }
}
