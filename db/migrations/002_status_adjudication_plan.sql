-- Operational status, program priority, conflict adjudication and the
-- strategic plan. Applies on top of 001_init.sql and keeps all existing rows.

-- Operational status of a bench or equipment item: Full, Partial or Not
-- Mission Capable. Separate from `status`, which says whether it is bookable
-- at all. Set by lab admins.
ALTER TABLE resource
  ADD COLUMN operational_status text NOT NULL DEFAULT 'fmc'
    CONSTRAINT resource_operational_status_check CHECK (operational_status IN ('fmc', 'pmc', 'nmc')),
  ADD COLUMN operational_note text,
  ADD COLUMN operational_updated_at timestamptz,
  ADD COLUMN operational_updated_by text;

-- Program priority: 1 is the highest. Lab admins rank programs, and the rank
-- is shown when they adjudicate a booking conflict.
ALTER TABLE program ADD COLUMN priority integer;
UPDATE program p SET priority = ranked.n
FROM (SELECT id, row_number() OVER (ORDER BY sort_order, name) AS n FROM program) ranked
WHERE ranked.id = p.id;
ALTER TABLE program
  ALTER COLUMN priority SET NOT NULL,
  ADD CONSTRAINT program_priority_check CHECK (priority > 0);

-- A request that conflicts with an existing booking can be submitted anyway.
-- It is stored as a 'pending' booking whose allocations are also 'pending':
-- the overlap constraint only covers 'active' allocations, so a pending
-- request never blocks anyone. When an admin approves it, its allocations
-- become active and the constraint checks them like any other booking.
ALTER TABLE booking DROP CONSTRAINT booking_state_check;
ALTER TABLE booking
  ADD CONSTRAINT booking_state_check
    CHECK (state IN ('pending', 'confirmed', 'cancelled', 'declined', 'displaced')),
  ADD COLUMN decided_at timestamptz,
  ADD COLUMN decided_by text,
  ADD COLUMN decision_note text,
  -- For a displaced booking: the approved request that took its place.
  ADD COLUMN displaced_by uuid REFERENCES booking (id);

CREATE INDEX booking_pending_idx ON booking (created_at) WHERE state = 'pending';
CREATE INDEX booking_decided_idx ON booking (decided_at) WHERE decided_at IS NOT NULL;

ALTER TABLE allocation DROP CONSTRAINT allocation_state_check;
ALTER TABLE allocation
  ADD CONSTRAINT allocation_state_check CHECK (state IN ('pending', 'active', 'released'));

ALTER TABLE booking_request DROP CONSTRAINT booking_request_outcome_check;
ALTER TABLE booking_request
  ADD CONSTRAINT booking_request_outcome_check CHECK (outcome IN ('confirmed', 'denied', 'pending'));

-- Strategic plan: which effort each program expects to run on which bench,
-- by date. Entered in the monthly planning meeting. Separate from bookings:
-- it reserves nothing, and overlapping entries are allowed so they can be
-- discussed. Rows are never deleted; removing an entry sets removed_at.
CREATE TABLE plan_entry (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id      uuid NOT NULL REFERENCES lab (id),
  resource_id uuid NOT NULL,
  program_id  uuid NOT NULL REFERENCES program (id),
  effort      text NOT NULL CHECK (length(btrim(effort)) > 0),
  start_date  date NOT NULL,
  end_date    date NOT NULL,
  status      text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'tentative')),
  notes       text,
  created_by  text NOT NULL,
  updated_by  text NOT NULL,
  removed_at  timestamptz,
  removed_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  FOREIGN KEY (resource_id, lab_id) REFERENCES resource (id, lab_id)
);

CREATE INDEX plan_entry_dates_idx ON plan_entry (start_date, end_date) WHERE removed_at IS NULL;
CREATE INDEX plan_entry_resource_idx ON plan_entry (resource_id) WHERE removed_at IS NULL;

CREATE TRIGGER plan_entry_updated_at BEFORE UPDATE ON plan_entry FOR EACH ROW EXECUTE FUNCTION set_updated_at();
