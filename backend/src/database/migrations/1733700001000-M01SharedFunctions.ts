import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M01SharedFunctions1733700001000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_set_updated_at() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        NEW.updated_at := now();
        RETURN NEW;
      END $$;
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_guard_status_transition() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        allowed text[];
      BEGIN
        IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
          RETURN NEW;
        END IF;

        allowed := CASE TG_TABLE_NAME
          WHEN 'users' THEN ARRAY[
            'PENDING_VERIFICATION>ACTIVE','ACTIVE>SUSPENDED','SUSPENDED>ACTIVE']
          WHEN 'organizations' THEN ARRAY[
            'ACTIVE>SUSPENDED','SUSPENDED>ACTIVE']
          WHEN 'events' THEN ARRAY[
            'DRAFT>PUBLISHED','PUBLISHED>CANCELLED']
          WHEN 'orders' THEN ARRAY[
            'PENDING_PAYMENT>PAID','PENDING_PAYMENT>EXPIRED',
            'PENDING_PAYMENT>REVIEW_REQUIRED','EXPIRED>REVIEW_REQUIRED',
            'REVIEW_REQUIRED>PAID','REVIEW_REQUIRED>REFUND_PENDING','REVIEW_REQUIRED>EXPIRED',
            'REFUND_PENDING>REFUNDED']
          WHEN 'payments' THEN ARRAY[
            'INITIATED>PENDING','INITIATED>SUCCESSFUL','INITIATED>FAILED','INITIATED>EXPIRED',
            'PENDING>SUCCESSFUL','PENDING>FAILED','PENDING>EXPIRED',
            'EXPIRED>SUCCESSFUL','FAILED>SUCCESSFUL']
          WHEN 'tickets' THEN ARRAY[
            'ISSUED>CHECKED_IN','ISSUED>VOIDED']
          WHEN 'scanner_assignments' THEN ARRAY[
            'ACTIVE>REVOKED']
          WHEN 'support_conversations' THEN ARRAY[
            'OPEN>IN_PROGRESS','OPEN>RESOLVED','IN_PROGRESS>RESOLVED','RESOLVED>OPEN']
        END;

        IF NOT ((OLD.status || '>' || NEW.status) = ANY (allowed)) THEN
          RAISE EXCEPTION 'illegal % status transition: % -> %',
            TG_TABLE_NAME, OLD.status, NEW.status
            USING ERRCODE = 'EV409';
        END IF;
        RETURN NEW;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_guard_status_transition();`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_set_updated_at();`);
  }
}
