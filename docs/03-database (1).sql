-- =====================================================================
-- Eventora — Reference PostgreSQL schema (companion of 03-database.md)
-- Version 1.1 · PostgreSQL 14+ · No extensions required
-- Aligned with 02-architecture.md v1.7 and 03-database.md v1.1.
-- v1.1 NOTE: this file has not been executed by the person who revised it.
-- Run it on an empty scratch database first:  psql -v ON_ERROR_STOP=1 -f 03-database.sql
--
-- This is the DESIGN reference, split into the migration groups used in
-- 03-database.md section 13. In the real repo each "MIGRATION Mxx" block
-- becomes one hand-written TypeORM migration (queryRunner.query(...)).
-- Do NOT run `typeorm migration:generate` against this schema (see 03 §11).
-- =====================================================================

-- =====================================================================
-- M01  Shared functions (used by many tables)
-- =====================================================================

-- Keeps updated_at correct even for raw SQL / query-builder updates.
CREATE OR REPLACE FUNCTION fn_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Last line of defence for state machines (architecture section 7).
-- The service layer still uses conditional UPDATEs (WHERE status = :expected)
-- and returns 409; this trigger only catches bugs that slip past the service.
-- SQLSTATE 'EV409' is a custom code the backend maps to HTTP 409.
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

-- =====================================================================
-- M02  users, email_otps, refresh_sessions            (build step 3)
-- =====================================================================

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
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_users_status_guard BEFORE UPDATE OF status ON users
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

-- One row per (user, purpose). A new OTP overwrites the old row (UPSERT), which
-- is exactly "a newer OTP invalidates the older one" and makes the 60 s
-- cooldown an atomic SQL condition (see 03-database.md flow A).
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
CREATE INDEX ix_email_otps_expires_at ON email_otps (expires_at);   -- cleanup job

CREATE TABLE refresh_sessions (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  char(64)    NOT NULL,          -- sha256 hex of the opaque refresh token
  previous_token_hash  char(64),             -- the token before the last rotation (grace window and reuse detection)
  previous_valid_until timestamptz,          -- rotation time + 10 seconds
  expires_at  timestamptz NOT NULL,
  rotated_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_refresh_sessions_token_hash UNIQUE (token_hash),
  CONSTRAINT uq_refresh_sessions_previous_hash UNIQUE (previous_token_hash),
  CONSTRAINT ck_refresh_sessions_previous CHECK ((previous_token_hash IS NULL) = (previous_valid_until IS NULL))
);
CREATE INDEX ix_refresh_sessions_user_id    ON refresh_sessions (user_id);     -- revoke all
CREATE INDEX ix_refresh_sessions_expires_at ON refresh_sessions (expires_at);  -- cleanup job

-- =====================================================================
-- M03  organizations, organization_members             (build step 4)
-- =====================================================================

CREATE TABLE organizations (
  id           uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  name         varchar(120) NOT NULL,
  slug         varchar(50)  NOT NULL,
  description  varchar(2000),
  status       varchar(15)  NOT NULL DEFAULT 'ACTIVE',
  created_at   timestamptz  NOT NULL DEFAULT now(),
  updated_at   timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT uq_organizations_slug UNIQUE (slug),
  CONSTRAINT ck_organizations_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 50),
  CONSTRAINT ck_organizations_name CHECK (char_length(btrim(name)) >= 2),
  CONSTRAINT ck_organizations_status CHECK (status IN ('ACTIVE','SUSPENDED'))
);
CREATE TRIGGER trg_organizations_updated_at BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_organizations_status_guard BEFORE UPDATE OF status ON organizations
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

CREATE TABLE organization_members (
  organization_id uuid        NOT NULL REFERENCES organizations(id),
  user_id         uuid        NOT NULL REFERENCES users(id),
  role            varchar(15) NOT NULL DEFAULT 'ORG_ADMIN',
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_organization_members PRIMARY KEY (organization_id, user_id),
  CONSTRAINT ck_organization_members_role CHECK (role IN ('ORG_ADMIN'))
);
CREATE INDEX ix_organization_members_user_id ON organization_members (user_id);  -- "my organizations"

-- =====================================================================
-- M04  notifications                                    (build step 5)
-- =====================================================================
-- ref_type/ref_id is a deliberate polymorphic link WITHOUT a foreign key:
-- the notifications module sits below events/orders/support in the module
-- graph (architecture section 5) and must not depend on their tables.

CREATE TABLE notifications (
  id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid         NOT NULL REFERENCES users(id),
  type        varchar(30)  NOT NULL,
  title       varchar(150) NOT NULL,
  body        varchar(500) NOT NULL,
  ref_type    varchar(15),
  ref_id      uuid,
  read_at     timestamptz,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_notifications_type CHECK (type IN (
    'TICKET_PURCHASED','PAYMENT_FAILED','EVENT_UPDATED','EVENT_CANCELLED',
    'SCANNER_ASSIGNED','ORDER_REVIEW_REQUIRED',
    'REVIEW_TICKETS_ISSUED','REVIEW_REFUND_STARTED','REVIEW_REFUNDED')),
  CONSTRAINT ck_notifications_ref CHECK (
    (ref_type IS NULL AND ref_id IS NULL)
    OR (ref_type IN ('ORDER','EVENT','CONVERSATION') AND ref_id IS NOT NULL))
);
CREATE INDEX ix_notifications_user_created ON notifications (user_id, created_at DESC);
CREATE INDEX ix_notifications_user_unread  ON notifications (user_id) WHERE read_at IS NULL;

-- =====================================================================
-- M05  events, ticket_types                             (build step 6)
-- =====================================================================

CREATE TABLE events (
  id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid         NOT NULL REFERENCES organizations(id),
  title            varchar(150) NOT NULL,
  category         varchar(15)  NOT NULL,
  description      varchar(5000) NOT NULL,
  venue            varchar(200) NOT NULL,
  start_time       timestamptz  NOT NULL,
  end_time         timestamptz  NOT NULL,
  capacity         integer      NOT NULL,
  cover_image_url  varchar(500),
  status           varchar(10)  NOT NULL DEFAULT 'DRAFT',
  published_at     timestamptz,
  cancelled_at     timestamptz,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_events_title CHECK (char_length(btrim(title)) >= 3),
  CONSTRAINT ck_events_category CHECK (category IN ('TECHNOLOGY','SEMINAR','SPORTS','CONCERT','COMPETITION')),
  CONSTRAINT ck_events_time_order CHECK (end_time > start_time),
  CONSTRAINT ck_events_capacity CHECK (capacity BETWEEN 1 AND 5000),
  CONSTRAINT ck_events_cover_https CHECK (cover_image_url IS NULL OR cover_image_url ~ '^https://[^\s]+$'),
  CONSTRAINT ck_events_status CHECK (status IN ('DRAFT','PUBLISHED','CANCELLED')),
  CONSTRAINT ck_events_status_timestamps CHECK (
       (status = 'DRAFT'     AND published_at IS NULL     AND cancelled_at IS NULL)
    OR (status = 'PUBLISHED' AND published_at IS NOT NULL AND cancelled_at IS NULL)
    OR (status = 'CANCELLED' AND published_at IS NOT NULL AND cancelled_at IS NOT NULL))
);
CREATE INDEX ix_events_org_start ON events (organization_id, start_time DESC);
CREATE INDEX ix_events_public_start ON events (start_time) WHERE status = 'PUBLISHED';
CREATE INDEX ix_events_public_category_start ON events (category, start_time) WHERE status = 'PUBLISHED';
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_events_status_guard BEFORE UPDATE OF status ON events
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

CREATE TABLE ticket_types (
  id             uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid         NOT NULL REFERENCES events(id),
  name           varchar(80)  NOT NULL,
  price_paisa    integer      NOT NULL,
  quantity       integer      NOT NULL,
  sold           integer      NOT NULL DEFAULT 0,
  sales_start_at timestamptz,
  sales_end_at   timestamptz,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT uq_ticket_types_id_event UNIQUE (id, event_id),   -- target of composite FKs
  CONSTRAINT ck_ticket_types_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_ticket_types_price CHECK (price_paisa BETWEEN 1 AND 100000000),
  CONSTRAINT ck_ticket_types_quantity CHECK (quantity BETWEEN 1 AND 5000),
  CONSTRAINT ck_ticket_types_sold CHECK (sold >= 0 AND sold <= quantity),
  CONSTRAINT ck_ticket_types_sales_window CHECK (
    sales_start_at IS NULL OR sales_end_at IS NULL OR sales_end_at > sales_start_at)
);
CREATE UNIQUE INDEX uq_ticket_types_event_name ON ticket_types (event_id, lower(name));
CREATE TRIGGER trg_ticket_types_updated_at BEFORE UPDATE ON ticket_types
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Cross-row invariant: SUM(ticket_types.quantity) <= events.capacity.
-- The trigger takes the event row lock first, so two concurrent inserts for the
-- same event are serialized and cannot both pass on a stale sum.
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
CREATE TRIGGER trg_ticket_types_capacity
  BEFORE INSERT OR UPDATE OF quantity, event_id ON ticket_types
  FOR EACH ROW EXECUTE FUNCTION fn_ticket_types_capacity_guard();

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
CREATE TRIGGER trg_events_capacity
  BEFORE UPDATE OF capacity ON events
  FOR EACH ROW EXECUTE FUNCTION fn_events_capacity_guard();

-- ---------------------------------------------------------------------
-- Deletion guards (architecture 8.7). The application role may DELETE only
-- from events and ticket_types (besides email_otps and refresh_sessions);
-- these triggers decide what may actually go. Foreign keys additionally block
-- deleting anything an order, ticket or attendee refers to.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_events_delete_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'only a DRAFT event can be deleted (event %, status %)', OLD.id, OLD.status
      USING ERRCODE = 'EV409';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER trg_events_delete_guard BEFORE DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION fn_events_delete_guard();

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
CREATE TRIGGER trg_ticket_types_delete_guard BEFORE DELETE ON ticket_types
  FOR EACH ROW EXECUTE FUNCTION fn_ticket_types_delete_guard();

-- =====================================================================
-- M06  orders, order_items, order_attendees             (build step 7)
-- =====================================================================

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
  CONSTRAINT uq_orders_id_event  UNIQUE (id, event_id),               -- composite FK targets
  CONSTRAINT uq_orders_id_total  UNIQUE (id, total_amount_paisa),
  CONSTRAINT ck_orders_status CHECK (status IN (
    'PENDING_PAYMENT','PAID','EXPIRED','REVIEW_REQUIRED','REFUND_PENDING','REFUNDED')),
  CONSTRAINT ck_orders_currency CHECK (currency = 'PKR'),
  CONSTRAINT ck_orders_total CHECK (total_amount_paisa BETWEEN 1 AND 1000000000),
  CONSTRAINT ck_orders_expiry CHECK (expires_at > created_at),
  CONSTRAINT ck_orders_paid_at CHECK ((status = 'PAID') = (paid_at IS NOT NULL)),
  CONSTRAINT ck_orders_review_reason CHECK (review_reason IS NULL OR review_reason IN (
    'LATE_PAYMENT','OUT_OF_STOCK','EVENT_CANCELLED','PENDING_TIMEOUT','AMOUNT_MISMATCH')),
  CONSTRAINT ck_orders_review_pair CHECK ((review_reason IS NULL) = (review_required_at IS NULL)),
  CONSTRAINT ck_orders_review_state CHECK (
    status NOT IN ('REVIEW_REQUIRED','REFUND_PENDING','REFUNDED') OR review_reason IS NOT NULL)
);
CREATE INDEX ix_orders_user_created   ON orders (user_id, created_at DESC);
CREATE INDEX ix_orders_user_event     ON orders (user_id, event_id);
CREATE INDEX ix_orders_event_status   ON orders (event_id, status);
CREATE INDEX ix_orders_pending_expiry ON orders (expires_at) WHERE status = 'PENDING_PAYMENT';
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_orders_status_guard BEFORE UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

-- order_items: exactly ONE row per order (UNIQUE(order_id)) = the
-- "one ticket type per order" rule made structural.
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
CREATE INDEX ix_order_items_ticket_type ON order_items (ticket_type_id);

CREATE TABLE order_attendees (
  order_item_id  uuid         NOT NULL REFERENCES order_items(id),
  seq_no         smallint     NOT NULL,
  attendee_name  varchar(100) NOT NULL,
  CONSTRAINT pk_order_attendees PRIMARY KEY (order_item_id, seq_no),
  CONSTRAINT ck_order_attendees_seq CHECK (seq_no BETWEEN 1 AND 10),
  CONSTRAINT ck_order_attendees_name CHECK (char_length(btrim(attendee_name)) >= 2)
);

-- "An attendee name for EVERY ticket": exactly quantity rows, seq_no 1..quantity.
-- Deferred => checked at COMMIT, after the service has inserted item + attendees.
CREATE OR REPLACE FUNCTION fn_check_order_attendees() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_item_id  uuid;
  v_qty      smallint;
  v_count    integer;
  v_max_seq  integer;
BEGIN
  -- IF/ELSE (not CASE): plpgsql resolves NEW.<field> at plan time, so a CASE that
  -- mentions a column the current table lacks fails even in the untaken branch.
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
CREATE CONSTRAINT TRIGGER trg_order_items_attendees_complete
  AFTER INSERT ON order_items
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_check_order_attendees();
CREATE CONSTRAINT TRIGGER trg_order_attendees_complete
  AFTER INSERT ON order_attendees
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_check_order_attendees();

-- =====================================================================
-- M07  payments, tickets                                (build step 8)
-- =====================================================================

CREATE TABLE payments (
  id                    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid         NOT NULL,
  provider              varchar(10)  NOT NULL,
  merchant_ref          varchar(64)  NOT NULL,   -- OUR reference sent to the provider
  provider_ref          varchar(100),            -- THE PROVIDER'S reference (unknown until it answers)
  amount_paisa          integer      NOT NULL,
  currency              varchar(3)   NOT NULL DEFAULT 'PKR',
  status                varchar(12)  NOT NULL DEFAULT 'INITIATED',
  provider_paid_at      timestamptz,             -- only a TRUSTED provider payment time; NULL = none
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
CREATE INDEX ix_payments_reconcile ON payments (last_checked_at NULLS FIRST)
  WHERE status IN ('INITIATED','PENDING');
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_payments_status_guard BEFORE UPDATE OF status ON payments
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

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
    AND (checked_in_at IS NULL) = (checked_in_by IS NULL)),
  CONSTRAINT ck_tickets_voided CHECK ((status = 'VOIDED') = (voided_at IS NOT NULL))
);
CREATE INDEX ix_tickets_event_status ON tickets (event_id, status);
CREATE INDEX ix_tickets_purchaser    ON tickets (purchaser_id, created_at DESC);
CREATE INDEX ix_tickets_ticket_type  ON tickets (ticket_type_id);
CREATE TRIGGER trg_tickets_updated_at BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_tickets_status_guard BEFORE UPDATE OF status ON tickets
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

-- =====================================================================
-- M08  scanner_assignments                              (build step 9)
-- =====================================================================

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
-- At most ONE active assignment per (event, user); history of revoked rows is kept.
CREATE UNIQUE INDEX uq_scanner_assignments_active ON scanner_assignments (event_id, user_id)
  WHERE status = 'ACTIVE';
CREATE INDEX ix_scanner_assignments_user_active ON scanner_assignments (user_id)
  WHERE status = 'ACTIVE';
CREATE TRIGGER trg_scanner_assignments_updated_at BEFORE UPDATE ON scanner_assignments
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_scanner_assignments_status_guard BEFORE UPDATE OF status ON scanner_assignments
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

-- =====================================================================
-- M09  order_refunds (review-required orders only)      (build step 12)
-- =====================================================================

CREATE TABLE order_refunds (
  order_id          uuid         PRIMARY KEY REFERENCES orders(id),
  refund_reference  varchar(100),
  note              varchar(500),
  resolved_by       uuid         REFERENCES users(id),
  resolved_at       timestamptz,
  created_at        timestamptz  NOT NULL DEFAULT now(),   -- = when START_REFUND happened
  CONSTRAINT ck_order_refunds_resolution CHECK (
    (refund_reference IS NULL AND resolved_by IS NULL AND resolved_at IS NULL)
    OR (refund_reference IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND char_length(btrim(refund_reference)) >= 1))
);

-- =====================================================================
-- M10  support_conversations, support_messages          (build step 14)
-- =====================================================================

CREATE TABLE support_conversations (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id           uuid        NOT NULL REFERENCES users(id),
  organization_id       uuid        NOT NULL REFERENCES organizations(id),
  order_id              uuid        REFERENCES orders(id),
  status                varchar(12) NOT NULL DEFAULT 'OPEN',
  last_message_at       timestamptz NOT NULL DEFAULT now(),
  unread_for_org        boolean     NOT NULL DEFAULT false,
  unread_for_customer   boolean     NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_support_conversations_status CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED'))
);
-- At most one UNRESOLVED conversation per (customer, org, order) ...
CREATE UNIQUE INDEX uq_support_open_with_order
  ON support_conversations (customer_id, organization_id, order_id)
  WHERE order_id IS NOT NULL AND status <> 'RESOLVED';
-- ... and per (customer, org) when no order is linked.
CREATE UNIQUE INDEX uq_support_open_without_order
  ON support_conversations (customer_id, organization_id)
  WHERE order_id IS NULL AND status <> 'RESOLVED';
CREATE INDEX ix_support_inbox ON support_conversations (organization_id, status, last_message_at DESC);
CREATE INDEX ix_support_org_unread ON support_conversations (organization_id) WHERE unread_for_org;
CREATE INDEX ix_support_customer ON support_conversations (customer_id, last_message_at DESC);
CREATE TRIGGER trg_support_conversations_updated_at BEFORE UPDATE ON support_conversations
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
CREATE TRIGGER trg_support_conversations_status_guard BEFORE UPDATE OF status ON support_conversations
  FOR EACH ROW EXECUTE FUNCTION fn_guard_status_transition();

CREATE TABLE support_messages (
  id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid         NOT NULL REFERENCES support_conversations(id),
  sender_id        uuid         NOT NULL REFERENCES users(id),
  sender_role      varchar(10)  NOT NULL,
  body             varchar(1000) NOT NULL,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_support_messages_role CHECK (sender_role IN ('CUSTOMER','ORG_ADMIN')),
  CONSTRAINT ck_support_messages_body CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000)
);
CREATE INDEX ix_support_messages_conversation ON support_messages (conversation_id, created_at, id);

-- =====================================================================
-- M11  Roles and privileges (run once per environment by a privileged user;
--      NOT part of the TypeORM migrations because role names and passwords
--      are environment specific). Uncomment and adapt.
-- =====================================================================
-- CREATE ROLE eventora_owner LOGIN PASSWORD '<from the secret store>';   -- runs migrations, owns objects
-- CREATE ROLE eventora_app   LOGIN PASSWORD '<from the secret store>';   -- used by NestJS
-- GRANT USAGE ON SCHEMA public TO eventora_app;
-- GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO eventora_app;
-- GRANT DELETE ON email_otps, refresh_sessions, ticket_types, events TO eventora_app;
-- ALTER DEFAULT PRIVILEGES FOR ROLE eventora_owner IN SCHEMA public
--   GRANT SELECT, INSERT, UPDATE ON TABLES TO eventora_app;
-- ALTER ROLE eventora_app SET statement_timeout = '10s';
-- ALTER ROLE eventora_app SET lock_timeout = '5s';
-- ALTER ROLE eventora_app SET idle_in_transaction_session_timeout = '30s';
