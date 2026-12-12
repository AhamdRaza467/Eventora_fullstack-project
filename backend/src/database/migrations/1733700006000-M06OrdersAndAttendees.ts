import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M06OrdersAndAttendees1733700006000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE orders (
        id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id             uuid        NOT NULL REFERENCES users(id),
        event_id            uuid        NOT NULL REFERENCES events(id),
        status              varchar(20) NOT NULL DEFAULT 'PENDING_PAYMENT',
        currency            varchar(3)  NOT NULL DEFAULT 'PKR',
        total_amount_paisa  integer     NOT NULL,
        expires_at          timestamptz NOT NULL,
        paid_at             timestamptz,
        review_reason       varchar(25),
        review_required_at  timestamptz,
        created_at          timestamptz NOT NULL DEFAULT now(),
        updated_at          timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_orders_id_event  UNIQUE (id, event_id),
        CONSTRAINT uq_orders_id_total  UNIQUE (id, total_amount_paisa),
        CONSTRAINT ck_orders_status CHECK (status IN (
          'PENDING_PAYMENT','PAID','EXPIRED','REVIEW_REQUIRED','REFUND_PENDING','REFUNDED'
        )),
        CONSTRAINT ck_orders_currency CHECK (currency = 'PKR'),
        CONSTRAINT ck_orders_total CHECK (total_amount_paisa BETWEEN 1 AND 1000000000),
        CONSTRAINT ck_orders_expiry CHECK (expires_at > created_at),
        CONSTRAINT ck_orders_paid_at CHECK ((status = 'PAID') = (paid_at IS NOT NULL)),
        CONSTRAINT ck_orders_review_reason CHECK (review_reason IS NULL OR review_reason IN (
          'LATE_PAYMENT','OUT_OF_STOCK','EVENT_CANCELLED','PENDING_TIMEOUT','AMOUNT_MISMATCH'
        )),
        CONSTRAINT ck_orders_review_pair CHECK ((review_reason IS NULL) = (review_required_at IS NULL)),
        CONSTRAINT ck_orders_review_state CHECK (
          status NOT IN ('REVIEW_REQUIRED','REFUND_PENDING','REFUNDED') OR review_reason IS NOT NULL
        )
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_orders_user_created ON orders (user_id, created_at DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_orders_user_event ON orders (user_id, event_id);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_orders_event_status ON orders (event_id, status);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_orders_pending_expiry ON orders (expires_at) WHERE status = 'PENDING_PAYMENT';
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON orders
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_orders_status_guard BEFORE UPDATE OF status ON orders
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE order_items (
        id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id           uuid        NOT NULL,
        event_id           uuid        NOT NULL,
        ticket_type_id     uuid        NOT NULL,
        quantity           smallint    NOT NULL,
        unit_price_paisa   integer     NOT NULL,
        line_total_paisa   integer     NOT NULL,
        created_at         timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_order_items_order UNIQUE (order_id),
        CONSTRAINT ck_order_items_quantity CHECK (quantity BETWEEN 1 AND 10),
        CONSTRAINT ck_order_items_price CHECK (unit_price_paisa > 0),
        CONSTRAINT ck_order_items_line_total CHECK (line_total_paisa = quantity * unit_price_paisa),
        CONSTRAINT fk_order_items_order_event FOREIGN KEY (order_id, event_id)
          REFERENCES orders (id, event_id),
        CONSTRAINT fk_order_items_order_total FOREIGN KEY (order_id, line_total_paisa)
          REFERENCES orders (id, total_amount_paisa),
        CONSTRAINT fk_order_items_ticket_type_event FOREIGN KEY (ticket_type_id, event_id)
          REFERENCES ticket_types (id, event_id)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_order_items_ticket_type ON order_items (ticket_type_id);
    `);

    await queryRunner.query(`
      CREATE TABLE order_attendees (
        order_item_id  uuid         NOT NULL REFERENCES order_items(id),
        seq_no         smallint     NOT NULL,
        attendee_name  varchar(100) NOT NULL,
        CONSTRAINT pk_order_attendees PRIMARY KEY (order_item_id, seq_no),
        CONSTRAINT ck_order_attendees_seq CHECK (seq_no BETWEEN 1 AND 10),
        CONSTRAINT ck_order_attendees_name CHECK (char_length(btrim(attendee_name)) >= 2)
      );
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_check_order_attendees() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        v_item_id  uuid;
        v_qty      smallint;
        v_count    integer;
        v_max_seq  integer;
      BEGIN
        IF TG_TABLE_NAME = 'order_items' THEN
          v_item_id := NEW.id;
        ELSE
          v_item_id := NEW.order_item_id;
        END IF;
        SELECT quantity INTO v_qty FROM order_items WHERE id = v_item_id;
        SELECT count(*), COALESCE(max(seq_no), 0) INTO v_count, v_max_seq
          FROM order_attendees WHERE order_item_id = v_item_id;
        IF v_count <> v_qty OR v_max_seq <> v_qty THEN
          RAISE EXCEPTION 'order item % needs exactly % attendee names with seq_no 1..% (found %)',
            v_item_id, v_qty, v_qty, v_count
            USING ERRCODE = '23514', CONSTRAINT = 'ck_order_attendees_complete';
        END IF;
        RETURN NULL;
      END $$;
    `);

    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER trg_order_items_attendees_complete
        AFTER INSERT ON order_items
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_check_order_attendees();
    `);

    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER trg_order_attendees_complete
        AFTER INSERT ON order_attendees
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_check_order_attendees();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS order_attendees;`);
    await queryRunner.query(`DROP TABLE IF EXISTS order_items;`);
    await queryRunner.query(`DROP TABLE IF EXISTS orders;`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_check_order_attendees();`);
  }
}
