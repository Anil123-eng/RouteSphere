import { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type NullableTimestamp = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;

export interface UserTable {
  id: Generated<string>;
  email: string;
  password_hash: string;
  full_name: string;
  role: 'dispatcher' | 'driver' | 'warehouse_operator' | 'customer' | 'fleet_admin';
  phone: string | null;
  warehouse_id: string | null;
  is_active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RefreshTokenTable {
  id: Generated<string>;
  user_id: string;
  token_hash: string;
  family_id: string;
  expires_at: Timestamp;
  revoked_at: NullableTimestamp;
  replaced_by: string | null;
  user_agent: string | null;
  ip_address: string | null;
  created_at: Generated<Date>;
}

export interface WarehouseTable {
  id: Generated<string>;
  name: string;
  code: string;
  address_line: string;
  city: string;
  country: Generated<string>;
  lat: number;
  lng: number;
  timezone: Generated<string>;
  is_active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface VehicleTable {
  id: Generated<string>;
  warehouse_id: string;
  plate_number: string;
  vehicle_type: 'van' | 'truck' | 'refrigerated_truck' | 'motorcycle';
  capacity_weight_kg: number;
  capacity_volume_m3: number;
  status: Generated<'available' | 'in_use' | 'maintenance' | 'retired'>;
  odometer_km: Generated<number>;
  insurance_expires_on: ColumnType<Date | null, string | null | undefined, string | null>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DriverTable {
  id: Generated<string>;
  user_id: string;
  warehouse_id: string;
  license_number: string;
  license_expires_on: ColumnType<Date, string | Date, string | Date>;
  phone: string;
  status: Generated<'available' | 'on_duty' | 'off_duty' | 'suspended'>;
  current_vehicle_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ShipmentTable {
  id: Generated<string>;
  reference: string;
  customer_id: string;
  created_by: string;
  origin_warehouse_id: string;
  recipient_name: string;
  recipient_phone: string;
  destination_address: string;
  destination_city: string;
  destination_lat: number;
  destination_lng: number;
  status: Generated<'pending' | 'assigned' | 'in_transit' | 'delivered' | 'failed' | 'cancelled'>;
  priority: Generated<'standard' | 'express' | 'same_day'>;
  weight_kg: number;
  volume_m3: number;
  pickup_window_start: Timestamp;
  pickup_window_end: Timestamp;
  delivery_window_start: Timestamp;
  delivery_window_end: Timestamp;
  promised_at: Timestamp;
  assigned_driver_id: string | null;
  assigned_vehicle_id: string | null;
  route_plan_id: string | null;
  is_delayed: Generated<boolean>;
  delay_notified_at: NullableTimestamp;
  version: Generated<number>;
  notes: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ShippingLabelTable {
  id: Generated<string>;
  shipment_id: string;
  carrier: string;
  tracking_number: string;
  label_url: string;
  provider: string;
  created_at: Generated<Date>;
}

export interface ShipmentStopTable {
  id: Generated<string>;
  shipment_id: string;
  sequence: number;
  stop_type: 'pickup' | 'delivery';
  address: string;
  lat: number;
  lng: number;
  window_start: Timestamp;
  window_end: Timestamp;
  status: Generated<'pending' | 'arrived' | 'completed' | 'skipped'>;
  completed_at: NullableTimestamp;
  notes: string | null;
  created_at: Generated<Date>;
}

export interface RoutePlanTable {
  id: Generated<string>;
  shipment_id: string;
  vehicle_id: string;
  driver_id: string;
  status: Generated<'draft' | 'planned' | 'active' | 'completed' | 'cancelled'>;
  algorithm: Generated<string>;
  total_distance_km: Generated<number>;
  total_duration_min: Generated<number>;
  planned_start_at: Timestamp;
  created_by: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RouteStopTable {
  id: Generated<string>;
  route_plan_id: string;
  sequence: number;
  stop_type: 'pickup' | 'delivery';
  shipment_id: string | null;
  address: string;
  lat: number;
  lng: number;
  demand_weight_kg: Generated<number>;
  window_start: NullableTimestamp;
  window_end: NullableTimestamp;
  eta_at: NullableTimestamp;
  distance_from_prev_km: Generated<number>;
  duration_from_prev_min: Generated<number>;
  status: Generated<'pending' | 'arrived' | 'completed' | 'skipped'>;
}

export interface TrackingEventTable {
  id: Generated<string>;
  event_id: string;
  vehicle_id: string;
  driver_id: string | null;
  shipment_id: string | null;
  lat: number;
  lng: number;
  speed_kph: Generated<number>;
  heading_deg: number | null;
  accuracy_m: number | null;
  recorded_at: Timestamp;
  received_at: Generated<Date>;
  source: Generated<'gps_device' | 'mobile_app' | 'simulated' | 'manual'>;
  is_anomaly: Generated<boolean>;
  anomaly_reason: string | null;
}

export interface VehiclePositionTable {
  vehicle_id: string;
  event_id: string;
  lat: number;
  lng: number;
  speed_kph: Generated<number>;
  heading_deg: number | null;
  accuracy_m: number | null;
  recorded_at: Timestamp;
  updated_at: Generated<Date>;
}

export interface ShipmentStatusHistoryTable {
  id: Generated<string>;
  shipment_id: string;
  from_status: string | null;
  to_status: string;
  reason: string | null;
  changed_by: string | null;
  metadata: Generated<unknown>;
  created_at: Generated<Date>;
}

export interface DeliveryProofTable {
  id: Generated<string>;
  shipment_id: string;
  proof_type: 'photo' | 'signature' | 'otp' | 'document';
  file_url: string | null;
  signature_data: string | null;
  otp_code_hash: string | null;
  otp_verified: Generated<boolean>;
  recipient_name: string;
  notes: string | null;
  captured_by: string;
  captured_at: Generated<Date>;
  created_at: Generated<Date>;
}

export interface MaintenanceRecordTable {
  id: Generated<string>;
  vehicle_id: string;
  maintenance_type: 'preventive' | 'repair' | 'inspection' | 'tyres' | 'other';
  description: string;
  status: Generated<'scheduled' | 'in_progress' | 'completed' | 'cancelled'>;
  scheduled_at: Timestamp;
  completed_at: NullableTimestamp;
  odometer_km: number | null;
  cost_cents: number | null;
  vendor: string | null;
  created_by: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface NotificationTable {
  id: Generated<string>;
  user_id: string | null;
  shipment_id: string | null;
  channel: 'email' | 'sms' | 'push';
  template: string;
  payload: Generated<unknown>;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed' | 'dead_letter'>;
  attempts: Generated<number>;
  dedupe_key: string;
  provider_message_id: string | null;
  last_error: string | null;
  sent_at: NullableTimestamp;
  next_attempt_at: NullableTimestamp;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WebhookEventTable {
  id: Generated<string>;
  provider: string;
  external_id: string;
  payload: unknown;
  signature_valid: boolean;
  status: Generated<'received' | 'processed' | 'failed' | 'ignored'>;
  error: string | null;
  received_at: Generated<Date>;
  processed_at: NullableTimestamp;
}

export interface IdempotencyKeyTable {
  id: Generated<string>;
  user_id: string;
  idempotency_key: string;
  method: string;
  path: string;
  request_hash: string;
  response_status: number | null;
  response_body: unknown;
  created_at: Generated<Date>;
  expires_at: Generated<Date>;
}

export interface JobFailureTable {
  id: Generated<string>;
  queue: string;
  job_name: string;
  job_id: string | null;
  payload: Generated<unknown>;
  error: string;
  attempts: Generated<number>;
  status: Generated<'open' | 'retrying' | 'resolved' | 'discarded'>;
  created_at: Generated<Date>;
  resolved_at: NullableTimestamp;
}

export interface Database {
  users: UserTable;
  refresh_tokens: RefreshTokenTable;
  warehouses: WarehouseTable;
  vehicles: VehicleTable;
  drivers: DriverTable;
  shipments: ShipmentTable;
  shipping_labels: ShippingLabelTable;
  shipment_stops: ShipmentStopTable;
  route_plans: RoutePlanTable;
  route_stops: RouteStopTable;
  tracking_events: TrackingEventTable;
  vehicle_positions: VehiclePositionTable;
  shipment_status_history: ShipmentStatusHistoryTable;
  delivery_proofs: DeliveryProofTable;
  maintenance_records: MaintenanceRecordTable;
  notifications: NotificationTable;
  webhook_events: WebhookEventTable;
  idempotency_keys: IdempotencyKeyTable;
  job_failures: JobFailureTable;
}

export type User = Selectable<UserTable>;
export type Shipment = Selectable<ShipmentTable>;
export type Vehicle = Selectable<VehicleTable>;
export type Driver = Selectable<DriverTable>;
export type ShipmentInsert = Insertable<ShipmentTable>;
export type ShipmentUpdate = Updateable<ShipmentTable>;
