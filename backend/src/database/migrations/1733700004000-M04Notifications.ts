import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M04Notifications1733700004000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE notifications (
        id         uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    uuid         NOT NULL REFERENCES users(id),
        type       varchar(30)  NOT NULL,
        title      varchar(150) NOT NULL,
        body       varchar(500) NOT NULL,
        ref_type   varchar(15),
        ref_id     uuid,
        read_at    timestamptz,
        created_at timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT ck_notifications_type CHECK (type IN (
          'TICKET_PURCHASED','PAYMENT_FAILED','EVENT_UPDATED','EVENT_CANCELLED',
          'SCANNER_ASSIGNED','ORDER_REVIEW_REQUIRED',
          'REVIEW_TICKETS_ISSUED','REVIEW_REFUND_STARTED','REVIEW_REFUNDED'
        )),
        CONSTRAINT ck_notifications_ref CHECK (
          (ref_type IS NULL AND ref_id IS NULL)
          OR (ref_type IN ('ORDER','EVENT','CONVERSATION') AND ref_id IS NOT NULL)
        )
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_notifications_user_created ON notifications (user_id, created_at DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_notifications_user_unread ON notifications (user_id) WHERE read_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS notifications;`);
  }
}
