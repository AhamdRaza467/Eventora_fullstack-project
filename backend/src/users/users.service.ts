import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { UserSummaryDto } from './dto/user-summary.dto.js';
import { UserEntity } from './entities/user.entity.js';
import { UserStatus } from './users.enums.js';

export interface CreatePendingUserInput {
  name: string;
  email: string;
  passwordHash: string;
  rollNumber: string | null;
}

function isDuplicateEmailError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const driverError = (error as { driverError?: { code?: unknown; constraint?: unknown } })
    .driverError;
  return (
    driverError?.code === '23505' && driverError?.constraint === 'uq_users_email'
  );
}

@Injectable()
export class UsersService {
  constructor(private readonly dataSource: DataSource) {}

  private getRepository(manager?: EntityManager): Repository<UserEntity> {
    return (manager ?? this.dataSource).getRepository(UserEntity);
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<UserEntity | null> {
    return this.getRepository(manager).findOne({ where: { id } });
  }

  async findByEmail(
    email: string,
    manager?: EntityManager,
  ): Promise<UserEntity | null> {
    const normalizedEmail = email.trim().toLowerCase();
    return this.getRepository(manager).findOne({
      where: { email: normalizedEmail },
    });
  }

  async createPendingUser(
    input: CreatePendingUserInput,
    manager?: EntityManager,
  ): Promise<UserEntity> {
    const repo = this.getRepository(manager);
    const trimmedRoll = input.rollNumber?.trim();
    const user = repo.create({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      passwordHash: input.passwordHash,
      rollNumber: trimmedRoll && trimmedRoll.length > 0 ? trimmedRoll : null,
      status: UserStatus.PENDING_VERIFICATION,
      isSuperAdmin: false,
    });

    try {
      return await repo.save(user);
    } catch (error) {
      if (isDuplicateEmailError(error)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.EMAIL_TAKEN,
          'An account with this email already exists.',
        );
      }
      throw error;
    }
  }

  async activatePendingUser(
    userId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await this.getRepository(manager)
      .createQueryBuilder()
      .update(UserEntity)
      .set({ status: UserStatus.ACTIVE })
      .where('id = :userId AND status = :expectedStatus', {
        userId,
        expectedStatus: UserStatus.PENDING_VERIFICATION,
      })
      .execute();

    return (result.affected ?? 0) === 1;
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await this.getRepository(manager)
      .createQueryBuilder()
      .update(UserEntity)
      .set({ passwordHash })
      .where('id = :userId AND status = :expectedStatus', {
        userId,
        expectedStatus: UserStatus.ACTIVE,
      })
      .execute();

    return (result.affected ?? 0) === 1;
  }

  async getMe(userId: string): Promise<UserSummaryDto> {
    const user = await this.findById(userId);
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        'Authentication required.',
      );
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.ACCOUNT_NOT_ACTIVE,
        'Account is not active.',
      );
    }
    return this.toUserSummaryDto(user);
  }

  toUserSummaryDto(user: UserEntity): UserSummaryDto {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      rollNumber: user.rollNumber ?? null,
      status: user.status,
      isSuperAdmin: user.isSuperAdmin,
    };
  }
}
