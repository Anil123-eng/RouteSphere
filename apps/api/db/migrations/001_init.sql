-- RouteSphere initial schema
-- Owned by: Express business API (system of record)
-- Tracking-owned tables: tracking_events, vehicle_positions (written by FastAPI)
-- All timestamps are timezone-aware UTC.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('dispatcher','driver','warehouse_operator','customer','fleet_admin')),
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  family_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by uuid,
  user_agent text,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id, expires_at DESC);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

CREATE TABLE warehouses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  address_line text NOT NULL,
  city text NOT NULL,
  country text NOT NULL DEFAULT 'IN',
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  timezone text NOT NULL DEFAULT 'UTC',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN warehouse_id uuid REFERENCES warehouses(id);
CREATE INDEX users_warehouse_idx ON users (warehouse_id) WHERE warehouse_id IS NOT NULL;

CREATE TABLE vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  plate_number text NOT NULL UNIQUE,
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('van','truck','refrigerated_truck','motorcycle')),
  capacity_weight_kg numeric(10,2) NOT NULL CHECK (capacity_weight_kg > 0),
  capacity_volume_m3 numeric(10,2) NOT NULL CHECK (capacity_volume_m3 > 0),
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','in_use','maintenance','retired')),
  odometer_km numeric(12,1) NOT NULL DEFAULT 0 CHECK (odometer_km >= 0),
  insurance_expires_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vehicles_warehouse_status_idx ON vehicles (warehouse_id, status);

CREATE TABLE drivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  license_number text NOT NULL UNIQUE,
  license_expires_on date NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','on_duty','off_duty','suspended')),
  current_vehicle_id uuid UNIQUE REFERENCES vehicles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX drivers_warehouse_status_idx ON drivers (warehouse_id, status);

CREATE TABLE shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES users(id),
  created_by uuid NOT NULL REFERENCES users(id),
  origin_warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  recipient_name text NOT NULL,
  recipient_phone text NOT NULL,
  destination_address text NOT NULL,
  destination_city text NOT NULL,
  destination_lat double precision NOT NULL CHECK (destination_lat BETWEEN -90 AND 90),
  destination_lng double precision NOT NULL CHECK (destination_lng BETWEEN -180 AND 180),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','assigned','in_transit','delivered','failed','cancelled')),
  priority text NOT NULL DEFAULT 'standard' CHECK (priority IN ('standard','express','same_day')),
  weight_kg numeric(10,2) NOT NULL CHECK (weight_kg > 0),
  volume_m3 numeric(10,2) NOT NULL CHECK (volume_m3 > 0),
  pickup_window_start timestamptz NOT NULL,
  pickup_window_end timestamptz NOT NULL,
  delivery_window_start timestamptz NOT NULL,
  delivery_window_end timestamptz NOT NULL,
  promised_at timestamptz NOT NULL,
  assigned_driver_id uuid REFERENCES drivers(id),
  assigned_vehicle_id uuid REFERENCES vehicles(id),
  route_plan_id uuid,
  is_delayed boolean NOT NULL DEFAULT false,
  delay_notified_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipments_window_order_ck CHECK (
    pickup_window_start < pickup_window_end AND
    delivery_window_start < delivery_window_end AND
    pickup_window_end <= delivery_window_end
  ),
  CONSTRAINT shipments_assignment_ck CHECK (
    status NOT IN ('assigned','in_transit') OR
    (assigned_driver_id IS NOT NULL AND assigned_vehicle_id IS NOT NULL)
  )
);
CREATE INDEX shipments_status_promised_idx ON shipments (status, promised_at);
CREATE INDEX shipments_customer_idx ON shipments (customer_id, created_at DESC);
CREATE INDEX shipments_driver_idx ON shipments (assigned_driver_id, status);
CREATE INDEX shipments_vehicle_idx ON shipments (assigned_vehicle_id, status);
CREATE INDEX shipments_warehouse_idx ON shipments (origin_warehouse_id, created_at DESC);
CREATE INDEX shipments_delayed_idx ON shipments (promised_at) WHERE status NOT IN ('delivered','cancelled') AND is_delayed = false;
-- A driver and a vehicle can only be committed to one active shipment at a time.
-- This is the database-level guarantee behind concurrent dispatch requests.
CREATE UNIQUE INDEX shipments_active_driver_uq ON shipments (assigned_driver_id)
  WHERE assigned_driver_id IS NOT NULL AND status IN ('assigned','in_transit');
CREATE UNIQUE INDEX shipments_active_vehicle_uq ON shipments (assigned_vehicle_id)
  WHERE assigned_vehicle_id IS NOT NULL AND status IN ('assigned','in_transit');

CREATE TABLE shipping_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
  carrier text NOT NULL,
  tracking_number text NOT NULL,
  label_url text NOT NULL,
  provider text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shipment_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence >= 1),
  stop_type text NOT NULL CHECK (stop_type IN ('pickup','delivery')),
  address text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','arrived','completed','skipped')),
  completed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipment_stops_window_ck CHECK (window_start < window_end),
  CONSTRAINT shipment_stops_unique_seq UNIQUE (shipment_id, sequence)
);
CREATE INDEX shipment_stops_shipment_idx ON shipment_stops (shipment_id, sequence);

CREATE TABLE route_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id),
  driver_id uuid NOT NULL REFERENCES drivers(id),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('draft','planned','active','completed','cancelled')),
  algorithm text NOT NULL DEFAULT 'nearest_neighbor+2opt',
  total_distance_km numeric(10,2) NOT NULL DEFAULT 0 CHECK (total_distance_km >= 0),
  total_duration_min integer NOT NULL DEFAULT 0 CHECK (total_duration_min >= 0),
  planned_start_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX route_plans_shipment_idx ON route_plans (shipment_id, created_at DESC);

ALTER TABLE shipments
  ADD CONSTRAINT shipments_route_plan_fk FOREIGN KEY (route_plan_id) REFERENCES route_plans(id) ON DELETE SET NULL;

CREATE TABLE route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_plan_id uuid NOT NULL REFERENCES route_plans(id) ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence >= 1),
  stop_type text NOT NULL CHECK (stop_type IN ('pickup','delivery')),
  shipment_id uuid REFERENCES shipments(id) ON DELETE SET NULL,
  address text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  demand_weight_kg numeric(10,2) NOT NULL DEFAULT 0 CHECK (demand_weight_kg >= 0),
  window_start timestamptz,
  window_end timestamptz,
  eta_at timestamptz,
  distance_from_prev_km numeric(10,2) NOT NULL DEFAULT 0,
  duration_from_prev_min integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','arrived','completed','skipped')),
  CONSTRAINT route_stops_unique_seq UNIQUE (route_plan_id, sequence)
);
CREATE INDEX route_stops_plan_idx ON route_stops (route_plan_id, sequence);

CREATE TABLE tracking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id),
  driver_id uuid REFERENCES drivers(id),
  shipment_id uuid REFERENCES shipments(id),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  speed_kph numeric(6,2) NOT NULL DEFAULT 0 CHECK (speed_kph >= 0),
  heading_deg numeric(6,2) CHECK (heading_deg >= 0 AND heading_deg < 360),
  accuracy_m numeric(8,2) CHECK (accuracy_m >= 0),
  recorded_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'simulated' CHECK (source IN ('gps_device','mobile_app','simulated','manual')),
  is_anomaly boolean NOT NULL DEFAULT false,
  anomaly_reason text,
  CONSTRAINT tracking_events_recorded_past_ck CHECK (recorded_at < now() + interval '10 minutes')
);
CREATE INDEX tracking_events_vehicle_recorded_idx ON tracking_events (vehicle_id, recorded_at DESC);
CREATE INDEX tracking_events_shipment_recorded_idx ON tracking_events (shipment_id, recorded_at DESC);
CREATE INDEX tracking_events_received_idx ON tracking_events (received_at DESC);
CREATE INDEX tracking_events_anomaly_idx ON tracking_events (is_anomaly) WHERE is_anomaly = true;

-- Latest trustworthy projection. Only newer non-anomalous events may move it.
CREATE TABLE vehicle_positions (
  vehicle_id uuid PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES tracking_events(event_id) ON DELETE CASCADE,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  speed_kph numeric(6,2) NOT NULL DEFAULT 0,
  heading_deg numeric(6,2),
  accuracy_m numeric(8,2),
  recorded_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vehicle_positions_recorded_idx ON vehicle_positions (recorded_at DESC);

CREATE TABLE shipment_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  reason text,
  changed_by uuid REFERENCES users(id),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipment_status_history_shipment_idx ON shipment_status_history (shipment_id, created_at DESC);

CREATE TABLE delivery_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
  proof_type text NOT NULL CHECK (proof_type IN ('photo','signature','otp','document')),
  file_url text,
  signature_data text,
  otp_code_hash text,
  otp_verified boolean NOT NULL DEFAULT false,
  recipient_name text NOT NULL,
  notes text,
  captured_by uuid NOT NULL REFERENCES users(id),
  captured_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_proofs_payload_ck CHECK (
    (proof_type = 'photo' AND file_url IS NOT NULL) OR
    (proof_type = 'signature' AND signature_data IS NOT NULL) OR
    (proof_type = 'otp' AND otp_code_hash IS NOT NULL) OR
    (proof_type = 'document' AND file_url IS NOT NULL)
  )
);

CREATE TABLE maintenance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  maintenance_type text NOT NULL CHECK (maintenance_type IN ('preventive','repair','inspection','tyres','other')),
  description text NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','in_progress','completed','cancelled')),
  scheduled_at timestamptz NOT NULL,
  completed_at timestamptz,
  odometer_km numeric(12,1) CHECK (odometer_km >= 0),
  cost_cents integer CHECK (cost_cents >= 0),
  vendor text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX maintenance_vehicle_status_idx ON maintenance_records (vehicle_id, status, scheduled_at);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  shipment_id uuid REFERENCES shipments(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email','sms','push')),
  template text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','dead_letter')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  dedupe_key text NOT NULL UNIQUE,
  provider_message_id text,
  last_error text,
  sent_at timestamptz,
  next_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_status_next_idx ON notifications (status, next_attempt_at);

CREATE TABLE webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  external_id text NOT NULL,
  payload jsonb NOT NULL,
  signature_valid boolean NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','failed','ignored')),
  error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT webhook_events_provider_external_uq UNIQUE (provider, external_id)
);

CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  CONSTRAINT idempotency_keys_user_key_uq UNIQUE (user_id, idempotency_key)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);

CREATE TABLE job_failures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue text NOT NULL,
  job_name text NOT NULL,
  job_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text NOT NULL,
  attempts integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','retrying','resolved','discarded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX job_failures_status_idx ON job_failures (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Defense in depth: reject illegal shipment state transitions in the database
-- even if an application bug bypasses the service layer.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_shipment_transition() RETURNS trigger AS $$
DECLARE
  allowed boolean := false;
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  allowed := CASE OLD.status
    WHEN 'pending'   THEN NEW.status IN ('assigned','cancelled')
    WHEN 'assigned'  THEN NEW.status IN ('pending','in_transit','failed','cancelled')
    WHEN 'in_transit' THEN NEW.status IN ('delivered','failed','cancelled')
    WHEN 'failed'    THEN NEW.status IN ('pending','in_transit','cancelled')
    ELSE false
  END;

  IF NOT allowed THEN
    RAISE EXCEPTION 'illegal shipment status transition: % -> %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER shipments_transition_trg
  BEFORE UPDATE OF status ON shipments
  FOR EACH ROW EXECUTE FUNCTION enforce_shipment_transition();

-- Keep updated_at honest without relying on every caller.
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_touch_trg BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER warehouses_touch_trg BEFORE UPDATE ON warehouses FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER vehicles_touch_trg BEFORE UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER drivers_touch_trg BEFORE UPDATE ON drivers FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER shipments_touch_trg BEFORE UPDATE ON shipments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER route_plans_touch_trg BEFORE UPDATE ON route_plans FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER maintenance_touch_trg BEFORE UPDATE ON maintenance_records FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER notifications_touch_trg BEFORE UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
