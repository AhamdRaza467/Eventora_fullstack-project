import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class M05EventsAndTicketTypes1733700005000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE events (
        id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id  uuid          NOT NULL REFERENCES organizations(id),
        title            varchar(150)  NOT NULL,
        category         varchar(15)   NOT NULL,
        description      varchar(5000) NOT NULL,
        venue            varchar(200)  NOT NULL,
        start_time       timestamptz   NOT NULL,
        end_time         timestamptz   NOT NULL,
        capacity         integer       NOT NULL,
        cover_image_url  varchar(500),
        status           varchar(10)   NOT NULL DEFAULT 'DRAFT',
        published_at     timestamptz,
        cancelled_at     timestamptz,
        created_at       timestamptz   NOT NULL DEFAULT now(),
        updated_at       timestamptz   NOT NULL DEFAULT now(),
        CONSTRAINT ck_events_title CHECK (char_length(btrim(title)) >= 3),
        CONSTRAINT ck_events_category CHECK (
          category IN ('TECHNOLOGY','SEMINAR','SPORTS','CONCERT','COMPETITION')
        ),
        CONSTRAINT ck_events_time_order CHECK (end_time > start_time),
        CONSTRAINT ck_events_capacity CHECK (capacity BETWEEN 1 AND 5000),
        CONSTRAINT ck_events_cover_https CHECK (
          cover_image_url IS NULL OR cover_image_url ~ '^https://[^\\s]+$'
        ),
        CONSTRAINT ck_events_status CHECK (status IN ('DRAFT','PUBLISHED','CANCELLED')),
        CONSTRAINT ck_events_status_timestamps CHECK (
             (status = 'DRAFT'     AND published_at IS NULL     AND cancelled_at IS NULL)
          OR (status = 'PUBLISHED' AND published_at IS NOT NULL AND cancelled_at IS NULL)
          OR (status = 'CANCELLED' AND published_at IS NOT NULL AND cancelled_at IS NOT NULL)
        )
      );
    `);

    await queryRunner.query(`
      CREATE INDEX ix_events_org_start ON events (organization_id, start_time DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX ix_events_public_start ON events (start_time) WHERE status = 'PUBLISHED';
    `);

    await queryRunner.query(`
      CREATE INDEX ix_events_public_category_start ON events (category, start_time) WHERE status = 'PUBLISHED';
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON events
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_events_status_guard BEFORE UPDATE OF status ON events
        FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();
    `);

    await queryRunner.query(`
      CREATE TABLE ticket_types (
        id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id       uuid        NOT NULL REFERENCES events(id),
        name           varchar(80) NOT NULL,
        price_paisa    integer     NOT NULL,
        quantity       integer     NOT NULL,
        sold           integer     NOT NULL DEFAULT 0,
        sales_start_at timestamptz,
        sales_end_at   timestamptz,
        created_at     timestamptz NOT NULL DEFAULT now(),
        updated_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_ticket_types_id_event UNIQUE (id, event_id),
        CONSTRAINT ck_ticket_types_name CHECK (char_length(btrim(name)) >= 1),
        CONSTRAINT ck_ticket_types_price CHECK (price_paisa BETWEEN 1 AND 100000000),
        CONSTRAINT ck_ticket_types_quantity CHECK (quantity BETWEEN 1 AND 5000),
        CONSTRAINT ck_ticket_types_sold CHECK (sold >= 0 AND sold <= quantity),
        CONSTRAINT ck_ticket_types_sales_window CHECK (
          sales_start_at IS NULL OR sales_end_at IS NULL OR sales_end_at > sales_start_at
        )
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_ticket_types_event_name ON ticket_types (event_id, lower(name));
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_ticket_types_updated_at BEFORE UPDATE ON ticket_types
        FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_ticket_types_capacity_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        v_capacity integer;
        v_others   integer;
      BEGIN
        SELECT capacity INTO v_capacity FROM events WHERE id = NEW.event_id FOR NO KEY UPDATE;
        SELECT COALESCE(SUM(quantity), 0) INTO v_others
          FROM ticket_types WHERE event_id = NEW.event_id AND id <> NEW.id;
        IF v_others + NEW.quantity > v_capacity THEN
          RAISE EXCEPTION 'ticket type quantities (%) exceed event capacity (%)',
            v_others + NEW.quantity, v_capacity
            USING ERRCODE = '23514', CONSTRAINT = 'ck_ticket_types_within_capacity';
        END IF;
        RETURN NEW;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_ticket_types_capacity
        BEFORE INSERT OR UPDATE OF quantity, event_id ON ticket_types
        FOR EACH ROW EXECUTE FUNCTION fn_ticket_types_capacity_guard();
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_events_capacity_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        v_total integer;
      BEGIN
        SELECT COALESCE(SUM(quantity), 0) INTO v_total FROM ticket_types WHERE event_id = NEW.id;
        IF v_total > NEW.capacity THEN
          RAISE EXCEPTION 'event capacity (%) is below ticket type quantities (%)',
            NEW.capacity, v_total
            USING ERRCODE = '23514', CONSTRAINT = 'ck_events_capacity_covers_ticket_types';
        END IF;
        RETURN NEW;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_events_capacity
        BEFORE UPDATE OF capacity ON events
        FOR EACH ROW EXECUTE FUNCTION fn_events_capacity_guard();
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_events_delete_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status <> 'DRAFT' THEN
          RAISE EXCEPTION 'only a DRAFT event can be deleted (event %, status %)', OLD.id, OLD.status
            USING ERRCODE = 'EV409';
        END IF;
        RETURN OLD;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_events_delete_guard BEFORE DELETE ON events
        FOR EACH ROW EXECUTE FUNCTION fn_events_delete_guard();
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_ticket_types_delete_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        v_status varchar(20);
      BEGIN
        SELECT status INTO v_status FROM events WHERE id = OLD.event_id;
        IF OLD.sold <> 0 THEN
          RAISE EXCEPTION 'ticket type % has sold tickets and cannot be deleted', OLD.id
            USING ERRCODE = 'EV409';
        END IF;
        IF v_status = 'CANCELLED' THEN
          RAISE EXCEPTION 'ticket types of a CANCELLED event cannot be deleted (ticket type %)', OLD.id
            USING ERRCODE = 'EV409';
        END IF;
        IF v_status = 'PUBLISHED'
           AND (SELECT count(*) FROM ticket_types WHERE event_id = OLD.event_id) <= 1 THEN
          RAISE EXCEPTION 'the last ticket type of a PUBLISHED event cannot be deleted (ticket type %)', OLD.id
            USING ERRCODE = 'EV409';
        END IF;
        RETURN OLD;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_ticket_types_delete_guard BEFORE DELETE ON ticket_types
        FOR EACH ROW EXECUTE FUNCTION fn_ticket_types_delete_guard();
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eventora_app') THEN
          GRANT DELETE ON TABLE public.events, public.ticket_types TO eventora_app;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS ticket_types;`);
    await queryRunner.query(`DROP TABLE IF EXISTS events;`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_ticket_types_delete_guard();`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_events_delete_guard();`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_events_capacity_guard();`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS fn_ticket_types_capacity_guard();`);
  }
}
