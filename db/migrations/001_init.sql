-- Phase 1 (MVP) schema for the Test Bench Scheduling and Reservation System.
-- Follows section 6 of the technical design document. Later phases add
-- app_user, access_grant, maintenance_window, recurrence and the rpt_ views
-- as new migration files; nothing here needs to be rewritten for them.
--
-- Conventions: UUID keys, timestamps in UTC (timestamptz), half-open ranges
-- [start, end), emails stored lowercase, rows never deleted.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

-- One row per lab. Booking policy lives in settings so it is data, not code:
-- minDurationMinutes, maxDurationMinutes, maxAdvanceDays, maxActiveBookingsPerEmail.
CREATE TABLE lab (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name         text NOT NULL,
  timezone     text NOT NULL,
  slot_minutes integer NOT NULL DEFAULT 30 CHECK (slot_minutes IN (15, 30, 60)),
  settings     jsonb NOT NULL DEFAULT '{}',
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Programs are global across labs.
CREATE TABLE program (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE,
  name       text NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A bench or a piece of specialty equipment. One table so allocation has a
-- single foreign key target and a single overlap constraint.
CREATE TABLE resource (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id             uuid NOT NULL REFERENCES lab (id),
  kind               text NOT NULL CHECK (kind IN ('bench', 'equipment')),
  code               text NOT NULL,
  name               text NOT NULL,
  description        text,
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'retired')),
  parent_resource_id uuid REFERENCES resource (id),
  specs              jsonb NOT NULL DEFAULT '{}',
  sort_order         integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lab_id, kind, code),
  UNIQUE (id, lab_id)
);

-- A confirmed reservation. Until Active Directory sign-in (Phase 2) the
-- requester is a name and a lowercase email.
CREATE TABLE booking (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id          uuid NOT NULL REFERENCES lab (id),
  requester_name  text NOT NULL,
  requester_email text NOT NULL CHECK (requester_email = lower(requester_email)),
  program_id      uuid NOT NULL REFERENCES program (id),
  period          tstzrange NOT NULL CHECK (
                    lower(period) IS NOT NULL AND upper(period) IS NOT NULL
                    AND lower_inc(period) AND NOT upper_inc(period)
                    AND NOT isempty(period)
                  ),
  state           text NOT NULL DEFAULT 'confirmed' CHECK (state IN ('confirmed', 'cancelled')),
  purpose         text NOT NULL,
  cancelled_at    timestamptz,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, period),
  UNIQUE (id, lab_id)
);

CREATE INDEX booking_requester_email_idx ON booking (requester_email);
CREATE INDEX booking_period_idx ON booking USING gist (period);

-- One row per resource held by a booking. The exclusion constraint is what
-- guarantees no double-booking, even under concurrent requests: two active
-- rows for the same resource can never have overlapping periods.
CREATE TABLE allocation (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL,
  lab_id      uuid NOT NULL,
  booking_id  uuid NOT NULL,
  period      tstzrange NOT NULL,
  state       text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'released')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  -- An allocation's period is always identical to its booking's period.
  FOREIGN KEY (booking_id, period) REFERENCES booking (id, period) ON UPDATE CASCADE,
  -- A booking in one lab cannot hold a resource in another.
  FOREIGN KEY (booking_id, lab_id) REFERENCES booking (id, lab_id),
  FOREIGN KEY (resource_id, lab_id) REFERENCES resource (id, lab_id),
  CONSTRAINT allocation_no_overlap
    EXCLUDE USING gist (resource_id WITH =, period WITH &&) WHERE (state = 'active')
);

CREATE INDEX allocation_booking_idx ON allocation (booking_id);

-- Every request ever made, including denied ones. Denials are what quantify
-- unmet demand, so this table is written even when no booking is created.
CREATE TABLE booking_request (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id           uuid REFERENCES lab (id),
  requester_name   text,
  requester_email  text,
  program_id       uuid REFERENCES program (id),
  mode             text NOT NULL DEFAULT 'pinned' CHECK (mode IN ('pinned', 'requirements')),
  resource_id      uuid REFERENCES resource (id),
  requested_period tstzrange,
  requirements     jsonb NOT NULL DEFAULT '{}',
  outcome          text NOT NULL CHECK (outcome IN ('confirmed', 'denied')),
  denial_reason    text CHECK (denial_reason IN
                     ('no_capacity', 'unauthorized', 'maintenance_conflict', 'policy_limit', 'invalid_request')),
  denial_detail    text,
  booking_id       uuid REFERENCES booking (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((outcome = 'denied') = (denial_reason IS NOT NULL))
);

CREATE INDEX booking_request_created_idx ON booking_request (created_at);
CREATE INDEX booking_request_resource_idx ON booking_request (resource_id);

-- Append-only record of changes.
CREATE TABLE audit_event (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor       text NOT NULL,
  lab_id      uuid REFERENCES lab (id),
  entity_type text NOT NULL,
  entity_id   uuid NOT NULL,
  action      text NOT NULL,
  "before"    jsonb,
  "after"     jsonb
);

CREATE INDEX audit_event_entity_idx ON audit_event (entity_type, entity_id);

CREATE FUNCTION audit_event_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is append-only';
END $$;

CREATE TRIGGER audit_event_no_change
  BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();

CREATE TRIGGER lab_updated_at        BEFORE UPDATE ON lab        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER program_updated_at    BEFORE UPDATE ON program    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER resource_updated_at   BEFORE UPDATE ON resource   FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER booking_updated_at    BEFORE UPDATE ON booking    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER allocation_updated_at BEFORE UPDATE ON allocation FOR EACH ROW EXECUTE FUNCTION set_updated_at();
