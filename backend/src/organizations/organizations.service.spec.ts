import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { UserStatus } from '../users/users.enums.js';
import { type UsersService } from '../users/users.service.js';
import { OrganizationRole, OrganizationStatus } from './organizations.enums.js';
import { OrganizationsService } from './organizations.service.js';

describe('OrganizationsService', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const orgId = '660e8400-e29b-41d4-a716-446655440001';
  let manager: { query: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
    getRepository: ReturnType<typeof vi.fn>;
  };
  let usersService: { findByEmail: ReturnType<typeof vi.fn> };
  let service: OrganizationsService;

  beforeEach(() => {
    manager = { query: vi.fn() };
    dataSource = {
      query: vi.fn(),
      transaction: vi.fn(
        async (cb: (txManager: EntityManager) => Promise<unknown>) =>
          cb(manager as unknown as EntityManager),
      ),
      getRepository: vi.fn(),
    };
    usersService = { findByEmail: vi.fn() };
    service = new OrganizationsService(
      dataSource as unknown as DataSource,
      usersService as unknown as UsersService,
    );
  });

  it('creates organization and ORG_ADMIN membership in one transaction and maps slug clash to 409 SLUG_TAKEN', async () => {
    const createdAt = new Date('2026-12-12T10:00:00.000Z');
    manager.query
      .mockResolvedValueOnce([
        {
          id: orgId,
          name: 'Computer Science Society',
          slug: 'cs-society',
          description: 'Tech events',
          status: OrganizationStatus.ACTIVE,
          created_at: createdAt,
        },
      ])
      .mockResolvedValueOnce([]);

    const created = await service.createOrganization(userId, {
      name: '  Computer Science Society  ',
      slug: 'CS-Society',
      description: '  Tech events  ',
    });

    expect(created).toEqual({
      id: orgId,
      name: 'Computer Science Society',
      slug: 'cs-society',
      description: 'Tech events',
      status: OrganizationStatus.ACTIVE,
      role: OrganizationRole.ORG_ADMIN,
      createdAt: createdAt.toISOString(),
    });

    manager.query.mockRejectedValueOnce({
      driverError: { code: '23505', constraint: 'uq_organizations_slug' },
    });

    await expect(
      service.createOrganization(userId, {
        name: 'Duplicate Org',
        slug: 'cs-society',
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SLUG_TAKEN,
    });
  });

  it('throws 404 ORGANIZATION_NOT_FOUND when caller lacks ORG_ADMIN membership', async () => {
    dataSource.query.mockResolvedValueOnce([]);

    try {
      await service.getMyOrganizationDetails(orgId, userId);
      expect.unreachable('Expected ORGANIZATION_NOT_FOUND');
    } catch (err) {
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
      expect((err as AppException).errorCode).toBe(
        ErrorCode.ORGANIZATION_NOT_FOUND,
      );
    }
  });

  it('enforces ACTIVE target user and idempotent membership on addOrgAdmin', async () => {
    const now = new Date('2026-12-12T10:05:00.000Z');
    // requireOrgAdmin passes
    dataSource.query.mockResolvedValueOnce([
      {
        id: orgId,
        name: 'CS',
        slug: 'cs-soc',
        description: null,
        status: OrganizationStatus.ACTIVE,
        created_at: now,
        updated_at: now,
      },
    ]);
    usersService.findByEmail.mockResolvedValueOnce({
      id: '770e8400-e29b-41d4-a716-446655440002',
      name: 'Pending User',
      email: 'pending@example.com',
      status: UserStatus.PENDING_VERIFICATION,
    });

    await expect(
      service.addOrgAdmin(orgId, userId, 'pending@example.com'),
    ).rejects.toMatchObject({ errorCode: ErrorCode.USER_NOT_FOUND });

    // Existing admin -> created: false
    dataSource.query
      .mockResolvedValueOnce([
        {
          id: orgId,
          name: 'CS',
          slug: 'cs-soc',
          description: null,
          status: OrganizationStatus.ACTIVE,
          created_at: now,
          updated_at: now,
        },
      ])
      .mockResolvedValueOnce([]) // INSERT ON CONFLICT DO NOTHING -> 0 rows
      .mockResolvedValueOnce([
        { role: OrganizationRole.ORG_ADMIN, created_at: now },
      ]);
    usersService.findByEmail.mockResolvedValueOnce({
      id: '770e8400-e29b-41d4-a716-446655440003',
      name: 'Sana',
      email: 'sana@example.com',
      status: UserStatus.ACTIVE,
    });

    const existing = await service.addOrgAdmin(orgId, userId, 'sana@example.com');
    expect(existing).toEqual({
      created: false,
      member: {
        user: {
          id: '770e8400-e29b-41d4-a716-446655440003',
          name: 'Sana',
          email: 'sana@example.com',
        },
        role: OrganizationRole.ORG_ADMIN,
        createdAt: now.toISOString(),
      },
    });
  });

  it('rejects invalid or missing public organization slug with 404 ORGANIZATION_NOT_FOUND', async () => {
    await expect(
      service.getPublicOrganizationBySlug('Invalid Slug!', 1, 20),
    ).rejects.toMatchObject({ errorCode: ErrorCode.ORGANIZATION_NOT_FOUND });
    expect(dataSource.query).not.toHaveBeenCalled();

    dataSource.query.mockResolvedValueOnce([]);
    await expect(
      service.getPublicOrganizationBySlug('missing-org', 1, 20),
    ).rejects.toMatchObject({ errorCode: ErrorCode.ORGANIZATION_NOT_FOUND });
  });

  it('lists organizations for Super Admin and maps suspend/reactivate conflicts cleanly', async () => {
    const now = new Date('2026-12-12T10:10:00.000Z');
    dataSource.query
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([
        {
          id: orgId,
          name: 'CS Society',
          slug: 'cs-society',
          status: OrganizationStatus.ACTIVE,
          created_at: now,
        },
      ]);

    const list = await service.listAllForAdmin(1, 20, OrganizationStatus.ACTIVE);
    expect(list).toEqual({
      items: [
        {
          id: orgId,
          name: 'CS Society',
          slug: 'cs-society',
          status: OrganizationStatus.ACTIVE,
          eventsCount: 0,
          createdAt: now.toISOString(),
        },
      ],
      meta: { page: 1, limit: 20, total: 1 },
    });

    // Missing org -> 404 ORGANIZATION_NOT_FOUND
    dataSource.query.mockResolvedValueOnce([[], 0]);
    dataSource.getRepository.mockReturnValueOnce({
      findOne: vi.fn().mockResolvedValueOnce(null),
    });
    await expect(
      service.setOrganizationStatus(
        orgId,
        OrganizationStatus.ACTIVE,
        OrganizationStatus.SUSPENDED,
      ),
    ).rejects.toMatchObject({ errorCode: ErrorCode.ORGANIZATION_NOT_FOUND });

    // Already suspended -> 409 INVALID_TRANSITION
    dataSource.query.mockResolvedValueOnce([[], 0]);
    dataSource.getRepository.mockReturnValueOnce({
      findOne: vi.fn().mockResolvedValueOnce({
        id: orgId,
        status: OrganizationStatus.SUSPENDED,
      }),
    });
    await expect(
      service.setOrganizationStatus(
        orgId,
        OrganizationStatus.ACTIVE,
        OrganizationStatus.SUSPENDED,
      ),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INVALID_TRANSITION });
  });
});
