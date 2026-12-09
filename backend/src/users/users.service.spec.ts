import { HttpStatus } from '@nestjs/common';
import { type DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { type UserEntity } from './entities/user.entity.js';
import { UserStatus } from './users.enums.js';
import { UsersService } from './users.service.js';

function createUserEntity(overrides: Partial<UserEntity> = {}): UserEntity {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Ahmad',
    email: 'ahmad@example.com',
    passwordHash: 'bcrypt-hash-secret',
    rollNumber: 'BCS-123',
    status: UserStatus.ACTIVE,
    isSuperAdmin: false,
    createdAt: new Date('2026-12-09T00:00:00Z'),
    updatedAt: new Date('2026-12-09T00:00:00Z'),
    ...overrides,
  };
}

describe('UsersService', () => {
  let service: UsersService;
  let mockRepo: {
    findOne: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let mockExecute: ReturnType<typeof vi.fn>;
  let mockWhere: ReturnType<typeof vi.fn>;
  let mockSet: ReturnType<typeof vi.fn>;
  let mockUpdate: ReturnType<typeof vi.fn>;
  let mockDataSource: { getRepository: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockExecute = vi.fn().mockResolvedValue({ affected: 1 });
    mockWhere = vi.fn().mockReturnValue({ execute: mockExecute });
    mockSet = vi.fn().mockReturnValue({ where: mockWhere });
    mockUpdate = vi.fn().mockReturnValue({ set: mockSet });

    mockRepo = {
      findOne: vi.fn(),
      create: vi.fn((dto: Partial<UserEntity>) => createUserEntity(dto)),
      save: vi.fn(async (entity: UserEntity) => entity),
      createQueryBuilder: vi.fn().mockReturnValue({ update: mockUpdate }),
    };

    mockDataSource = {
      getRepository: vi.fn().mockReturnValue(mockRepo as unknown as Repository<UserEntity>),
    };

    service = new UsersService(mockDataSource as unknown as DataSource);
  });

  it('normalizes email when querying findByEmail and uses provided EntityManager', async () => {
    const managerRepo = { findOne: vi.fn().mockResolvedValue(null) };
    const getRepoSpy = vi.fn().mockReturnValue(managerRepo);
    const mockManager = {
      getRepository: getRepoSpy,
    } as unknown as EntityManager;

    await service.findByEmail('  AHMAD@Example.COM  ', mockManager);

    expect(getRepoSpy).toHaveBeenCalledTimes(1);
    expect(managerRepo.findOne).toHaveBeenCalledWith({
      where: { email: 'ahmad@example.com' },
    });
  });

  it('creates pending user with normalized fields and maps uq_users_email to 409 EMAIL_TAKEN', async () => {
    const created = await service.createPendingUser({
      name: '  Ahmad  ',
      email: '  AHMAD@Example.com ',
      passwordHash: 'hashed',
      rollNumber: '   ',
    });

    expect(created.name).toBe('Ahmad');
    expect(created.email).toBe('ahmad@example.com');
    expect(created.rollNumber).toBeNull();
    expect(created.status).toBe(UserStatus.PENDING_VERIFICATION);
    expect(created.isSuperAdmin).toBe(false);

    mockRepo.save.mockRejectedValueOnce({
      driverError: { code: '23505', constraint: 'uq_users_email' },
    });

    let caught: unknown;
    try {
      await service.createPendingUser({
        name: 'Ahmad',
        email: 'ahmad@example.com',
        passwordHash: 'hashed',
        rollNumber: null,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppException);
    expect((caught as AppException).getStatus()).toBe(HttpStatus.CONFLICT);
    expect((caught as AppException).errorCode).toBe(ErrorCode.EMAIL_TAKEN);
  });

  it('activates pending user conditionally and returns affected === 1 boolean', async () => {
    await expect(service.activatePendingUser('user-1')).resolves.toBe(true);
    expect(mockWhere).toHaveBeenCalledWith(
      'id = :userId AND status = :expectedStatus',
      { userId: 'user-1', expectedStatus: UserStatus.PENDING_VERIFICATION },
    );

    mockExecute.mockResolvedValueOnce({ affected: 0 });
    await expect(service.activatePendingUser('user-1')).resolves.toBe(false);
  });

  it('updates password hash only for ACTIVE users', async () => {
    await expect(service.updatePasswordHash('user-1', 'new-hash')).resolves.toBe(true);
    expect(mockWhere).toHaveBeenCalledWith(
      'id = :userId AND status = :expectedStatus',
      { userId: 'user-1', expectedStatus: UserStatus.ACTIVE },
    );

    mockExecute.mockResolvedValueOnce({ affected: 0 });
    await expect(service.updatePasswordHash('user-1', 'new-hash')).resolves.toBe(false);
  });

  it('returns UserSummaryDto (without passwordHash) from getMe for ACTIVE user', async () => {
    mockRepo.findOne.mockResolvedValueOnce(createUserEntity());

    const me = await service.getMe('550e8400-e29b-41d4-a716-446655440000');

    expect(me).toEqual({
      id: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Ahmad',
      email: 'ahmad@example.com',
      rollNumber: 'BCS-123',
      status: UserStatus.ACTIVE,
      isSuperAdmin: false,
    });
    expect(me).not.toHaveProperty('passwordHash');
  });

  it('rejects missing user with 401 UNAUTHORIZED and non-ACTIVE user with 403 ACCOUNT_NOT_ACTIVE', async () => {
    mockRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.getMe('missing-id')).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });

    mockRepo.findOne.mockResolvedValueOnce(
      createUserEntity({ status: UserStatus.PENDING_VERIFICATION }),
    );
    await expect(service.getMe('pending-id')).rejects.toMatchObject({
      errorCode: ErrorCode.ACCOUNT_NOT_ACTIVE,
    });

    mockRepo.findOne.mockResolvedValueOnce(
      createUserEntity({ status: UserStatus.SUSPENDED }),
    );
    await expect(service.getMe('suspended-id')).rejects.toMatchObject({
      errorCode: ErrorCode.ACCOUNT_NOT_ACTIVE,
    });
  });
});
