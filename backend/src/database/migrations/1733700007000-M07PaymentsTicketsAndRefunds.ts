import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M07PaymentsTicketsAndRefunds1733700007000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE payments (
        id                    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id              uuid         NOT NULL,
        provider              varchar(10)  NOT NULL,
        merchant_ref          varchar(64)  NOT NULL,
        provider_ref          varchar(100),
        amount_paisa          integer      NOT NULL,
        currency              varchar(3)   NOT NULL DEFAULT 'PKR',
        status                varchar(12)  NOT NULL DEFAULT 'INITIATED',
        provider_paid_at      timestamptz,
        verified_at           timestamptz,
        last_checked_at       timestamptz,
        provider_message      varchar(255),
        last_provider_payload jsonb,
        created_at            timestamptz  NOT NULL DEFAULT now(),
        updated_at            timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT uq_payments_order UNIQUE (order_id),
        CONSTRAINT uq_payments_merchant_ref UNIQUE (merchant_ref),
        CONSTRAINT uq_payments_provider_ref UNIQUE (provider, provider_ref),
        CONSTRAINT fk_payments_order_amount FOREIGN KEY (order_id, amount_paisa)
          REFERENCES orders (id, total_amount_paisa),
        CONSTRAINT ck_payments_provider CHECK (provider IN ('MOCK','JAZZCASH')),
        CONSTRAINT ck_payments_currency CHECK (currency = 'PKR'),
        CONSTRAINT ck_payments_status CHECK (status IN ('INITIATED','PENDING','SUCCESSFUL','FAILED','EXPIRED')),
        CONSTRAINT ck_payments_paid_at CHECK (provider_paid_at IS NULL OR status = 'SUCCESSFUL'),
        CONSTRAINT ck_payments_success_verified CHECK (status <> 'SUCCESSFUL' OR verified_at IS NOT NULL)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_payments_reconcile ON payments (last_checked_at NULLS FIRST)
        WHERE status IN ('INITIATED','PENDING');
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_payments_status_guard BEFORE UPDATE OF status ON payments
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE tickets (
        id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        order_item_id   uuid         NOT NULL,
        seq_no          smallint     NOT NULL,
        event_id        uuid         NOT NULL,
        ticket_type_id  uuid         NOT NULL,
        purchaser_id    uuid         NOT NULL REFERENCES users(id),
        attendee_name   varchar(100) NOT NULL,
        status          varchar(10)  NOT NULL DEFAULT 'ISSUED',
        checked_in_at   timestamptz,
        checked_in_by   uuid         REFERENCES users(id),
        voided_at       timestamptz,
        created_at      timestamptz  NOT NULL DEFAULT now(),
        updated_at      timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT uq_tickets_item_seq UNIQUE (order_item_id, seq_no),
        CONSTRAINT fk_tickets_attendee FOREIGN KEY (order_item_id, seq_no)
          REFERENCES order_attendees (order_item_id, seq_no),
        CONSTRAINT fk_tickets_type_event FOREIGN KEY (ticket_type_id, event_id)
          REFERENCES ticket_types (id, event_id),
        CONSTRAINT ck_tickets_status CHECK (status IN ('ISSUED','CHECKED_IN','VOIDED')),
        CONSTRAINT ck_tickets_checkin CHECK (
          (status = 'CHECKED_IN') = (checked_in_at IS NOT NULL)
          AND (checked_in_at IS NULL) = (checked_in_by IS NULL)
        ),
        CONSTRAINT ck_tickets_voided CHECK ((status = 'VOIDED') = (voided_at IS NOT NULL))
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_tickets_event_status ON tickets (event_id, status);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_tickets_purchaser ON tickets (purchaser_id, created_at DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_tickets_ticket_type ON tickets (ticket_type_id);
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_tickets_updated_at BEFORE UPDATE ON tickets
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_tickets_status_guard BEFORE UPDATE OF status ON tickets
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE order_refunds (
        order_id          uuid         PRIMARY KEY REFERENCES orders(id),
        refund_reference  varchar(100),
        note              varchar(500),
        resolved_by       uuid         REFERENCES users(id),
        resolved_at       timestamptz,
        created_at        timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT ck_order_refunds_resolution CHECK (
          (refund_reference IS NULL AND resolved_by IS NULL AND resolved_at IS NULL)
          OR (refund_reference IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL
              AND char_length(btrim(refund_reference)) >= 1)
        )
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS order_refunds;`);
    await queryRunner.query(`DROP TABLE IF EXISTS tickets;`);
    await queryRunner.query(`DROP TABLE IF EXISTS payments;`);
  }
}
