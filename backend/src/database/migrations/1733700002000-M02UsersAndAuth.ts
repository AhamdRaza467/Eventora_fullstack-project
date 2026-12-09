import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M02UsersAndAuth1733700002000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        name            varchar(100) NOT NULL,
        email           varchar(255) NOT NULL,
        password_hash   varchar(255) NOT NULL,
        roll_number     varchar(30),
        status          varchar(25)  NOT NULL DEFAULT 'PENDING_VERIFICATION',
        is_super_admin  boolean      NOT NULL DEFAULT false,
        created_at      timestamptz  NOT NULL DEFAULT now(),
        updated_at      timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT uq_users_email UNIQUE (email),
        CONSTRAINT ck_users_email_normalized CHECK (email = lower(btrim(email))),
        CONSTRAINT ck_users_name CHECK (char_length(btrim(name)) >= 2),
        CONSTRAINT ck_users_status CHECK (status IN ('PENDING_VERIFICATION','ACTIVE','SUSPENDED')),
        CONSTRAINT ck_users_super_admin_active CHECK (NOT is_super_admin OR status <> 'PENDING_VERIFICATION')
      );
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_users_status_guard BEFORE UPDATE OF status ON users
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE email_otps (
        id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id       uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose       varchar(25) NOT NULL,
        code_hash     varchar(255) NOT NULL,
        expires_at    timestamptz NOT NULL,
        attempts      smallint    NOT NULL DEFAULT 0,
        consumed_at   timestamptz,
        last_sent_at  timestamptz NOT NULL DEFAULT now(),
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_email_otps_user_purpose UNIQUE (user_id, purpose),
        CONSTRAINT ck_email_otps_purpose CHECK (purpose IN ('EMAIL_VERIFICATION','PASSWORD_RESET')),
        CONSTRAINT ck_email_otps_attempts CHECK (attempts BETWEEN 0 AND 5)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_email_otps_expires_at ON email_otps (expires_at);
    `);

    await queryRunner.query(`
      CREATE TABLE refresh_sessions (
        id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id              uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash           char(64)    NOT NULL,
        previous_token_hash  char(64),
        previous_valid_until timestamptz,
        expires_at           timestamptz NOT NULL,
        rotated_at           timestamptz,
        created_at           timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_refresh_sessions_token_hash UNIQUE (token_hash),
        CONSTRAINT uq_refresh_sessions_previous_hash UNIQUE (previous_token_hash),
        CONSTRAINT ck_refresh_sessions_previous CHECK ((previous_token_hash IS NULL) = (previous_valid_until IS NULL))
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_refresh_sessions_user_id ON refresh_sessions (user_id);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_refresh_sessions_expires_at ON refresh_sessions (expires_at);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS refresh_sessions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS email_otps;`);
    await queryRunner.query(`DROP TABLE IF EXISTS users;`);
  }
}
