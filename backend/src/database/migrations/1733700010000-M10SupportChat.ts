import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M10SupportChat1733700010000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE support_conversations (
        id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        customer_id          uuid        NOT NULL REFERENCES users(id),
        organization_id      uuid        NOT NULL REFERENCES organizations(id),
        order_id             uuid        REFERENCES orders(id),
        status               varchar(12) NOT NULL DEFAULT 'OPEN',
        last_message_at      timestamptz NOT NULL DEFAULT now(),
        unread_for_org       boolean     NOT NULL DEFAULT false,
        unread_for_customer  boolean     NOT NULL DEFAULT false,
        created_at           timestamptz NOT NULL DEFAULT now(),
        updated_at           timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_support_conversations_status CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED'))
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_support_open_with_order
        ON support_conversations (customer_id, organization_id, order_id)
        WHERE order_id IS NOT NULL AND status <> 'RESOLVED';
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_support_open_without_order
        ON support_conversations (customer_id, organization_id)
        WHERE order_id IS NULL AND status <> 'RESOLVED';
    `);

    await queryRunner.query(`
      CREATE INDEX ix_support_inbox
        ON support_conversations (organization_id, status, last_message_at DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_support_org_unread
        ON support_conversations (organization_id)
        WHERE unread_for_org;
    `);

    await queryRunner.query(`
      CREATE INDEX ix_support_customer
        ON support_conversations (customer_id, last_message_at DESC);
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_support_conversations_updated_at
        BEFORE UPDATE ON support_conversations
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_support_conversations_status_guard
        BEFORE UPDATE OF status ON support_conversations
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE support_messages (
        id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id  uuid          NOT NULL REFERENCES support_conversations(id),
        sender_id        uuid          NOT NULL REFERENCES users(id),
        sender_role      varchar(10)   NOT NULL,
        body             varchar(1000) NOT NULL,
        created_at       timestamptz   NOT NULL DEFAULT now(),
        CONSTRAINT ck_support_messages_role CHECK (sender_role IN ('CUSTOMER','ORG_ADMIN')),
        CONSTRAINT ck_support_messages_body CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_support_messages_conversation
        ON support_messages (conversation_id, created_at, id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS support_messages;`);
    await queryRunner.query(`DROP TABLE IF EXISTS support_conversations;`);
  }
}
