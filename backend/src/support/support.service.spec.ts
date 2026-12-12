import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { type OrganizationsService } from '../organizations/organizations.service.js';
import { ConversationStatus } from './support.enums.js';
import { SupportService } from './support.service.js';

describe('SupportService', () => {
  const customerId = '550e8400-e29b-41d4-a716-446655440000';
  const strangerId = '660e8400-e29b-41d4-a716-446655440001';
  const orgId = '770e8400-e29b-41d4-a716-446655440002';
  const convId = '880e8400-e29b-41d4-a716-446655440003';
  const activeConvId = '990e8400-e29b-41d4-a716-446655440004';

  let manager: { query: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let organizationsService: { requireOrgAdmin: ReturnType<typeof vi.fn> };
  let service: SupportService;

  beforeEach(() => {
    manager = { query: vi.fn() };
    dataSource = {
      query: vi.fn(),
      transaction: vi.fn(
        async (cb: (txManager: EntityManager) => Promise<unknown>) =>
          cb(manager as unknown as EntityManager),
      ),
    };
    organizationsService = {
      requireOrgAdmin: vi.fn().mockResolvedValue(undefined),
    };
    service = new SupportService(
      dataSource as unknown as DataSource,
      organizationsService as unknown as OrganizationsService,
    );
  });

  it('rejects conversation start when both organizationId and orderId are omitted', async () => {
    await expect(
      service.startOrContinueConversation(customerId, {
        message: 'Need assistance.',
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.VALIDATION_FAILED,
    });
  });

  it('rejects listMessages when both after and before cursors are provided', async () => {
    await expect(
      service.listMessages(convId, customerId, {
        limit: 20,
        after: 'aa0e8400-e29b-41d4-a716-446655440005',
        before: 'bb0e8400-e29b-41d4-a716-446655440006',
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.VALIDATION_FAILED,
    });
  });

  it('throws 409 CONVERSATION_ALREADY_ACTIVE with active conversationId when reopening collides with uq_support_open_without_order', async () => {
    manager.query
      .mockResolvedValueOnce([
        {
          id: convId,
          customer_id: customerId,
          organization_id: orgId,
          order_id: null,
          status: ConversationStatus.RESOLVED,
        },
      ])
      .mockResolvedValueOnce([{ id: 'msg-1' }])
      .mockResolvedValueOnce([
        {
          id: 'msg-1',
          conversation_id: convId,
          sender_id: customerId,
          sender_name: 'Buyer',
          sender_role: 'CUSTOMER',
          body: 'Reopen attempt',
          created_at: new Date(),
        },
      ])
      .mockRejectedValueOnce({
        driverError: {
          code: '23505',
          constraint: 'uq_support_open_without_order',
        },
      });

    dataSource.query
      .mockResolvedValueOnce([
        { customer_id: customerId, organization_id: orgId, order_id: null },
      ])
      .mockResolvedValueOnce([{ id: activeConvId }]);

    try {
      await service.sendMessage(convId, customerId, { body: 'Reopen attempt' });
      expect.unreachable('Expected CONVERSATION_ALREADY_ACTIVE');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appErr = error as AppException;
      expect(appErr.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(appErr.errorCode).toBe(ErrorCode.CONVERSATION_ALREADY_ACTIVE);
      expect(appErr.details).toEqual({ conversationId: activeConvId });
    }
  });

  it('hides conversation behind 404 CONVERSATION_NOT_FOUND for unauthorized non-admin callers', async () => {
    manager.query
      .mockResolvedValueOnce([
        {
          id: convId,
          customer_id: customerId,
          organization_id: orgId,
          order_id: null,
          status: ConversationStatus.OPEN,
        },
      ])
      .mockResolvedValueOnce([]); // not an ORG_ADMIN

    await expect(
      service.getConversation(convId, strangerId),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.CONVERSATION_NOT_FOUND,
    });
  });

  it('rejects illegal status transitions with 409 INVALID_TRANSITION', async () => {
    manager.query
      .mockResolvedValueOnce([
        {
          id: convId,
          customer_id: customerId,
          organization_id: orgId,
          order_id: null,
          status: ConversationStatus.RESOLVED,
        },
      ])
      .mockResolvedValueOnce([{ '?column?': 1 }]) // is ORG_ADMIN
      .mockResolvedValueOnce([[], 0]); // conditional update matched 0 rows

    await expect(
      service.updateStatus(convId, strangerId, {
        status: ConversationStatus.IN_PROGRESS,
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.INVALID_TRANSITION,
    });
  });
});
