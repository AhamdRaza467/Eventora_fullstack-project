import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M03Organizations1733700003000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE organizations (
        id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
        name        varchar(120)  NOT NULL,
        slug        varchar(50)   NOT NULL,
        description varchar(2000),
        status      varchar(15)   NOT NULL DEFAULT 'ACTIVE',
        created_at  timestamptz   NOT NULL DEFAULT now(),
        updated_at  timestamptz   NOT NULL DEFAULT now(),
        CONSTRAINT uq_organizations_slug UNIQUE (slug),
        CONSTRAINT ck_organizations_slug CHECK (
          slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 50
        ),
        CONSTRAINT ck_organizations_name CHECK (char_length(btrim(name)) >= 2),
        CONSTRAINT ck_organizations_status CHECK (status IN ('ACTIVE','SUSPENDED'))
      );
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_organizations_updated_at BEFORE UPDATE ON organizations
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_organizations_status_guard BEFORE UPDATE OF status ON organizations
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE organization_members (
        organization_id uuid        NOT NULL REFERENCES organizations(id),
        user_id         uuid        NOT NULL REFERENCES users(id),
        role            varchar(15) NOT NULL DEFAULT 'ORG_ADMIN',
        created_at      timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_organization_members PRIMARY KEY (organization_id, user_id),
        CONSTRAINT ck_organization_members_role CHECK (role IN ('ORG_ADMIN'))
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_organization_members_user_id ON organization_members (user_id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS organization_members;`);
    await queryRunner.query(`DROP TABLE IF EXISTS organizations;`);
  }
}
