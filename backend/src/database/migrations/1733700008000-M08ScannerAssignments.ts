import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M08ScannerAssignments1733700008000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE scanner_assignments (
        id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id    uuid        NOT NULL REFERENCES events(id),
        user_id     uuid        NOT NULL REFERENCES users(id),
        status      varchar(10) NOT NULL DEFAULT 'ACTIVE',
        revoked_at  timestamptz,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_scanner_assignments_status CHECK (status IN ('ACTIVE','REVOKED')),
        CONSTRAINT ck_scanner_assignments_revoked CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL))
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_scanner_assignments_active
        ON scanner_assignments (event_id, user_id)
        WHERE status = 'ACTIVE';
    `);

    await queryRunner.query(`
      CREATE INDEX ix_scanner_assignments_user_active
        ON scanner_assignments (user_id)
        WHERE status = 'ACTIVE';
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_scanner_assignments_updated_at
        BEFORE UPDATE ON scanner_assignments
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_scanner_assignments_status_guard
        BEFORE UPDATE OF status ON scanner_assignments
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS scanner_assignments;`);
  }
}
