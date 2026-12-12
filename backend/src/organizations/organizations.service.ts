import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../common/errors/app.exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { PaginationMeta } from '../common/interfaces/api-response.interface.js';
import { UserStatus } from '../users/users.enums.js';
import { UsersService } from '../users/users.service.js';
import {
  CreateOrganizationDto,
  ORG_SLUG_REGEX,
} from './dto/create-organization.dto.js';
import type {
  AdminOrganizationItemDto,
  OrganizationAdminMemberDto,
  OrganizationMemberViewDto,
  PublicOrganizationPageDto,
} from './dto/organization-views.dto.js';
import { OrganizationEntity } from './entities/organization.entity.js';
import { OrganizationRole, OrganizationStatus } from './organizations.enums.js';

interface OrganizationMemberRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: OrganizationStatus;
  role: OrganizationRole;
  created_at: Date;
}

interface MemberAdminRow {
  id: string;
  name: string;
  email: string;
  role: OrganizationRole;
  created_at: Date;
}

interface PublicOrganizationEventRow {
  id: string;
  title: string;
  category: string;
  start_time: Date;
  end_time: Date;
  venue: string;
  cover_image_url: string | null;
  from_price_paisa: number;
}

interface PublicOrganizationRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

function isUniqueSlugError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const driverError = (
    error as { driverError?: { code?: unknown; constraint?: unknown }; code?: unknown; constraint?: unknown }
  );
  const code = driverError.driverError?.code ?? driverError.code;
  const constraint = driverError.driverError?.constraint ?? driverError.constraint;
  return code === '23505' && constraint === 'uq_organizations_slug';
}

function toMemberViewDto(row: OrganizationMemberRow): OrganizationMemberViewDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    status: row.status,
    role: row.role,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
  ) {}

  async createOrganization(
    userId: string,
    dto: CreateOrganizationDto,
  ): Promise<OrganizationMemberViewDto> {
    const normalizedSlug = dto.slug.trim().toLowerCase();
    const trimmedName = dto.name.trim();
    const trimmedDesc = dto.description?.trim() ?? null;
    const description = trimmedDesc && trimmedDesc.length > 0 ? trimmedDesc : null;

    try {
      return await this.dataSource.transaction(async (manager) => {
        const orgRows = (await manager.query(
          `INSERT INTO public.organizations (name, slug, description)
           VALUES ($1, $2, $3)
           RETURNING id, name, slug, description, status, created_at`,
          [trimmedName, normalizedSlug, description],
        )) as Array<Omit<OrganizationMemberRow, 'role'>>;

        const org = orgRows[0];
        if (!org) {
          throw new Error('Failed to insert organization.');
        }

        await manager.query(
          `INSERT INTO public.organization_members (organization_id, user_id, role)
           VALUES ($1, $2, $3)`,
          [org.id, userId, OrganizationRole.ORG_ADMIN],
        );

        return toMemberViewDto({
          ...org,
          role: OrganizationRole.ORG_ADMIN,
        });
      });
    } catch (error) {
      if (isUniqueSlugError(error)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.SLUG_TAKEN,
          'An organization with this slug already exists.',
        );
      }
      throw error;
    }
  }

  async listMyOrganizations(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ items: OrganizationMemberViewDto[]; meta: PaginationMeta }> {
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.organization_members
        WHERE user_id = $1`,
      [userId],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT o.id, o.name, o.slug, o.description, o.status, m.role, o.created_at
         FROM public.organization_members m
         JOIN public.organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    )) as OrganizationMemberRow[];

    return {
      items: rows.map(toMemberViewDto),
      meta: { page, limit, total },
    };
  }

  async getMyOrganizationDetails(
    organizationId: string,
    userId: string,
  ): Promise<OrganizationMemberViewDto> {
    const rows = (await this.dataSource.query(
      `SELECT o.id, o.name, o.slug, o.description, o.status, m.role, o.created_at
         FROM public.organization_members m
         JOIN public.organizations o ON o.id = m.organization_id
        WHERE o.id = $1 AND m.user_id = $2`,
      [organizationId, userId],
    )) as OrganizationMemberRow[];

    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORGANIZATION_NOT_FOUND,
        'Organization not found.',
      );
    }

    return toMemberViewDto(row);
  }

  async listOrganizationMembers(
    organizationId: string,
    callerUserId: string,
    page: number,
    limit: number,
  ): Promise<{ items: OrganizationAdminMemberDto[]; meta: PaginationMeta }> {
    await this.requireOrgAdmin(organizationId, callerUserId);
    const offset = (page - 1) * limit;

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.organization_members
        WHERE organization_id = $1`,
      [organizationId],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const rows = (await this.dataSource.query(
      `SELECT u.id, u.name, u.email, m.role, m.created_at
         FROM public.organization_members m
         JOIN public.users u ON u.id = m.user_id
        WHERE m.organization_id = $1
        ORDER BY m.created_at ASC, m.user_id ASC
        LIMIT $2 OFFSET $3`,
      [organizationId, limit, offset],
    )) as MemberAdminRow[];

    return {
      items: rows.map((row) => ({
        user: {
          id: row.id,
          name: row.name,
          email: row.email,
        },
        role: row.role,
        createdAt: row.created_at.toISOString(),
      })),
      meta: { page, limit, total },
    };
  }

  async addOrgAdmin(
    organizationId: string,
    callerUserId: string,
    email: string,
  ): Promise<{ created: boolean; member: OrganizationAdminMemberDto }> {
    await this.requireOrgAdmin(organizationId, callerUserId);

    const target = await this.usersService.findByEmail(email);
    if (!target || target.status !== UserStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.USER_NOT_FOUND,
        'Active user with that email was not found.',
      );
    }

    const inserted = (await this.dataSource.query(
      `INSERT INTO public.organization_members (organization_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, user_id) DO NOTHING
       RETURNING role, created_at`,
      [organizationId, target.id, OrganizationRole.ORG_ADMIN],
    )) as Array<{ role: OrganizationRole; created_at: Date }>;

    if (inserted[0]) {
      return {
        created: true,
        member: {
          user: {
            id: target.id,
            name: target.name,
            email: target.email,
          },
          role: inserted[0].role,
          createdAt: inserted[0].created_at.toISOString(),
        },
      };
    }

    const existing = (await this.dataSource.query(
      `SELECT role, created_at
         FROM public.organization_members
        WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, target.id],
    )) as Array<{ role: OrganizationRole; created_at: Date }>;

    const row = existing[0];
    if (!row) {
      throw new Error('Expected existing organization membership row.');
    }

    return {
      created: false,
      member: {
        user: {
          id: target.id,
          name: target.name,
          email: target.email,
        },
        role: row.role,
        createdAt: row.created_at.toISOString(),
      },
    };
  }

  async getPublicOrganizationBySlug(
    slug: string,
    page: number,
    limit: number,
  ): Promise<{ data: PublicOrganizationPageDto; meta: PaginationMeta }> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!ORG_SLUG_REGEX.test(normalizedSlug) || normalizedSlug.length < 3 || normalizedSlug.length > 50) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORGANIZATION_NOT_FOUND,
        'Organization not found.',
      );
    }

    const rows = (await this.dataSource.query(
      `SELECT id, name, slug, description
         FROM public.organizations
        WHERE slug = $1`,
      [normalizedSlug],
    )) as PublicOrganizationRow[];

    const org = rows[0];
    if (!org) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORGANIZATION_NOT_FOUND,
        'Organization not found.',
      );
    }

    const offset = (page - 1) * limit;
    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total
         FROM public.events
        WHERE organization_id = $1 AND status = 'PUBLISHED' AND end_time >= now()`,
      [org.id],
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    let events: Array<Record<string, unknown>> = [];
    if (total > 0) {
      const eventRows = (await this.dataSource.query(
        `SELECT e.id, e.title, e.category, e.start_time, e.end_time,
                e.venue, e.cover_image_url,
                COALESCE(
                  (SELECT MIN(tt.price_paisa)::int
                     FROM public.ticket_types tt
                    WHERE tt.event_id = e.id),
                  0
                ) AS from_price_paisa
           FROM public.events e
          WHERE e.organization_id = $1 AND e.status = 'PUBLISHED' AND e.end_time >= now()
          ORDER BY e.start_time ASC, e.id ASC
          LIMIT $2 OFFSET $3`,
        [org.id, limit, offset],
      )) as PublicOrganizationEventRow[];

      const orgSummary = {
        id: org.id,
        name: org.name,
        slug: org.slug,
      };
      events = eventRows.map((ev) => ({
        id: ev.id,
        title: ev.title,
        category: ev.category,
        startTime: ev.start_time.toISOString(),
        endTime: ev.end_time.toISOString(),
        venue: ev.venue,
        coverImageUrl: ev.cover_image_url,
        fromPricePaisa: ev.from_price_paisa,
        organization: orgSummary,
      }));
    }

    return {
      data: {
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          description: org.description,
        },
        events,
      },
      meta: { page, limit, total },
    };
  }

  async findById(
    organizationId: string,
    manager?: EntityManager,
  ): Promise<OrganizationEntity | null> {
    return (manager ?? this.dataSource)
      .getRepository(OrganizationEntity)
      .findOne({ where: { id: organizationId } });
  }

  async isOrgAdmin(
    organizationId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `SELECT 1
         FROM public.organization_members
        WHERE organization_id = $1 AND user_id = $2 AND role = $3
        LIMIT 1`,
      [organizationId, userId, OrganizationRole.ORG_ADMIN],
    )) as Array<Record<string, unknown>>;

    return rows.length > 0;
  }

  async requireOrgAdmin(
    organizationId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<OrganizationEntity> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `SELECT o.id, o.name, o.slug, o.description, o.status, o.created_at, o.updated_at
         FROM public.organizations o
         JOIN public.organization_members m ON m.organization_id = o.id
        WHERE o.id = $1 AND m.user_id = $2 AND m.role = $3`,
      [organizationId, userId, OrganizationRole.ORG_ADMIN],
    )) as Array<{
      id: string;
      name: string;
      slug: string;
      description: string | null;
      status: OrganizationStatus;
      created_at: Date;
      updated_at: Date;
    }>;

    const row = rows[0];
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORGANIZATION_NOT_FOUND,
        'Organization not found.',
      );
    }

    const entity = new OrganizationEntity();
    entity.id = row.id;
    entity.name = row.name;
    entity.slug = row.slug;
    entity.description = row.description;
    entity.status = row.status;
    entity.createdAt = row.created_at;
    entity.updatedAt = row.updated_at;
    return entity;
  }

  async getOrgAdminUserIds(
    organizationId: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    const executor = manager ?? this.dataSource;
    const rows = (await executor.query(
      `SELECT user_id
         FROM public.organization_members
        WHERE organization_id = $1 AND role = $2
        ORDER BY created_at ASC`,
      [organizationId, OrganizationRole.ORG_ADMIN],
    )) as Array<{ user_id: string }>;

    return rows.map((r) => r.user_id);
  }

  async listAllForAdmin(
    page: number,
    limit: number,
    status?: OrganizationStatus,
  ): Promise<{ items: AdminOrganizationItemDto[]; meta: PaginationMeta }> {
    const offset = (page - 1) * limit;
    const countParams: unknown[] = status ? [status] : [];
    const whereClause = status ? 'WHERE status = $1' : '';

    const countRows = (await this.dataSource.query(
      `SELECT count(*)::int AS total FROM public.organizations ${whereClause}`,
      countParams,
    )) as Array<{ total: number }>;
    const total = countRows[0]?.total ?? 0;

    if (total === 0) {
      return { items: [], meta: { page, limit, total: 0 } };
    }

    const listParams: unknown[] = status
      ? [status, limit, offset]
      : [limit, offset];
    const limitOffset = status ? 'LIMIT $2 OFFSET $3' : 'LIMIT $1 OFFSET $2';

    const rows = (await this.dataSource.query(
      `SELECT o.id, o.name, o.slug, o.status, o.created_at,
              (SELECT count(*)::int FROM public.events e WHERE e.organization_id = o.id) AS events_count
         FROM public.organizations o
        ${whereClause}
        ORDER BY o.created_at DESC, o.id DESC
        ${limitOffset}`,
      listParams,
    )) as Array<{
      id: string;
      name: string;
      slug: string;
      status: OrganizationStatus;
      created_at: Date;
      events_count?: number;
    }>;

    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        status: row.status,
        eventsCount: row.events_count ?? 0,
        createdAt: row.created_at.toISOString(),
      })),
      meta: { page, limit, total },
    };
  }

  async setOrganizationStatus(
    organizationId: string,
    fromStatus: OrganizationStatus,
    toStatus: OrganizationStatus,
  ): Promise<AdminOrganizationItemDto> {
    const [rows] = (await this.dataSource.query(
      `UPDATE public.organizations
          SET status = $1
        WHERE id = $2 AND status = $3
      RETURNING id, name, slug, status, created_at`,
      [toStatus, organizationId, fromStatus],
    )) as [
      Array<{
        id: string;
        name: string;
        slug: string;
        status: OrganizationStatus;
        created_at: Date;
      }>,
      number,
    ];

    const updated = rows[0];
    if (updated) {
      const eventCountRows = (await this.dataSource.query(
        `SELECT count(*)::int AS total FROM public.events WHERE organization_id = $1`,
        [updated.id],
      )) as Array<{ total: number }>;
      return {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        status: updated.status,
        eventsCount: eventCountRows[0]?.total ?? 0,
        createdAt: updated.created_at.toISOString(),
      };
    }

    const existing = await this.findById(organizationId);
    if (!existing) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.ORGANIZATION_NOT_FOUND,
        'Organization not found.',
      );
    }

    throw new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.INVALID_TRANSITION,
      `Organization is already ${existing.status.toLowerCase()}.`,
    );
  }
}
