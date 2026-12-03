export type Role =
  | 'fleet_admin'
  | 'dispatcher'
  | 'warehouse_operator'
  | 'driver'
  | 'customer';

export type ShipmentStatus =
  | 'pending'
  | 'assigned'
  | 'in_transit'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export type Priority = 'standard' | 'express' | 'same_day';

export interface User {
  id: string;
  email: string;
  full_name?: string;
  fullName?: string;
  role: Role;
  phone?: string | null;
  is_active?: boolean;
  warehouse_id?: string | null;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Shipment {
  id: string;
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
  status: ShipmentStatus;
  priority: Priority;
  weight_kg: number;
  volume_m3: number;
  pickup_window_start: string;
  pickup_window_end: string;
  delivery_window_start: string;
  delivery_window_end: string;
  promised_at: string;
  assigned_driver_id: string | null;
  assigned_vehicle_id: string | null;
  route_plan_id: string | null;
  is_delayed: boolean;
  delay_notified_at: string | null;
  notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  warehouse_name?: string;
  customer_name?: string;
  driver_name?: string;
}

export interface ShipmentStop {
  id: string;
  shipment_id: string;
  sequence: number;
  stop_type: 'pickup' | 'delivery';
  address: string;
  lat: number;
  lng: number;
  window_start: string;
  window_end: string;
  status?: string;
}

export interface StatusHistoryEntry {
  id: string;
  from_status: ShipmentStatus | null;
  to_status: ShipmentStatus;
  reason: string | null;
  created_at: string;
  changed_by: string | null;
}

export interface DeliveryProof {
  id: string;
  shipment_id: string;
  proof_type: 'photo' | 'signature' | 'otp' | 'document';
  file_url: string | null;
  recipient_name: string;
  notes: string | null;
  captured_at: string;
}

export interface LatestPosition {
  lat: number;
  lng: number;
  speed_kph?: number;
  heading_deg?: number | null;
  accuracy_m?: number | null;
  recorded_at: string;
}

export interface RoutePlan {
  id: string;
  shipment_id: string;
  vehicle_id: string;
  driver_id: string;
  algorithm: string;
  total_distance_km: string | number;
  total_duration_min: number;
  planned_start_at: string;
  created_at: string;
}

export interface RouteStop {
  id: string;
  route_plan_id: string;
  sequence: number;
  stop_type: string;
  address: string;
  lat: number;
  lng: number;
  eta_at: string | null;
  distance_from_prev_km: string | number;
  duration_from_prev_min: number;
}

export interface ShipmentDetail extends Shipment {
  stops: ShipmentStop[];
  history: StatusHistoryEntry[];
  proof: DeliveryProof | null;
  routePlan: RoutePlan | null;
  routeStops: RouteStop[];
  label: { id: string; tracking_number: string; carrier: string; label_url: string } | null;
  latestPosition: LatestPosition | null;
}

export interface TrackingView {
  shipmentId: string;
  reference: string;
  status: ShipmentStatus;
  isDelayed: boolean;
  promisedAt: string;
  destination: { city: string; address: string; lat: number; lng: number };
  latestPosition: {
    lat: number;
    lng: number;
    speedKph: number;
    headingDeg: number | null;
    accuracyM: number | null;
    recordedAt: string;
  } | null;
  eta: EtaEstimate | null;
  trackingWarning: string | null;
  events?: TrackingEvent[];
}

export interface TrackingEvent {
  id: string;
  event_id: string;
  vehicle_id: string;
  lat: number;
  lng: number;
  speed_kph: number;
  heading_deg: number | null;
  accuracy_m: number | null;
  recorded_at: string;
  is_anomaly: boolean;
  anomaly_reason: string | null;
  source: string;
}

export interface EtaEstimate {
  shipmentId: string;
  status: string;
  distanceKm: number;
  etaMinutes: number;
  estimatedArrival: string;
  late: boolean;
  confidence: 'low' | 'medium' | 'high';
  averageSpeedKph: number;
  positionRecordedAt: string;
  provider: string;
}

export interface PublicTracking {
  reference: string;
  status: ShipmentStatus;
  isDelayed: boolean;
  destinationCity: string;
  recipientName: string;
  promisedAt: string;
  latestPosition: { lat: number; lng: number; recordedAt: string } | null;
  eta: EtaEstimate | null;
  timeline: { to_status: ShipmentStatus; reason: string | null; created_at: string }[];
}

export interface Vehicle {
  id: string;
  warehouse_id: string;
  plate_number: string;
  vehicle_type: string;
  capacity_weight_kg: string | number;
  capacity_volume_m3: string | number;
  status: 'available' | 'in_use' | 'maintenance' | 'retired';
  odometer_km: string | number;
  insurance_expires_on: string | null;
  warehouse_name?: string;
}

export interface Driver {
  id: string;
  user_id: string;
  warehouse_id: string;
  license_number: string;
  license_expires_on: string;
  phone: string;
  status: 'available' | 'on_duty' | 'off_duty' | 'suspended';
  current_vehicle_id: string | null;
  full_name?: string;
  email?: string;
  warehouse_name?: string;
  vehicle_plate?: string | null;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  address_line: string;
  city: string;
  country: string;
  lat: string | number;
  lng: string | number;
  timezone: string;
  is_active: boolean;
}

export interface MaintenanceRecord {
  id: string;
  vehicle_id: string;
  maintenance_type: string;
  description: string;
  scheduled_at: string;
  completed_at: string | null;
  odometer_km: string | number | null;
  cost_cents: number | null;
  vendor: string | null;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  plate_number?: string;
}

export interface Notification {
  id: string;
  user_id: string | null;
  shipment_id: string | null;
  channel: string;
  template: string;
  payload: Record<string, unknown>;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'dead_letter';
  attempts: number;
  last_error: string | null;
  dedupe_key: string | null;
  reference?: string | null;
  created_at: string;
}

export interface FleetReport {
  generated_at: string;
  vehicles: Record<string, number>;
  total_vehicles: number;
  moving_vehicles: number;
  idle_vehicles: number;
  stale_positions: number;
  events_last_hour: number;
  delayed_shipments: number;
  average_speed_kph: number;
  positions: {
    vehicle_id: string;
    plate_number: string;
    status: string;
    lat: number | null;
    lng: number | null;
    speed_kph: number | null;
    recorded_at: string | null;
    age_seconds: number | null;
    moving: boolean;
  }[];
}

export interface AnalyticsSummary {
  shipments: {
    total: number;
    byStatus: Record<string, number>;
    delayed: number;
    onTimeRate: number | null;
  };
  fleet: { byStatus: Record<string, number> };
  byWarehouse: { name: string; count: number }[];
}

export interface FleetOverview {
  vehicles: Record<string, number>;
  drivers: Record<string, number>;
  openMaintenance: number;
  positions: {
    id: string;
    plate_number: string;
    status: string;
    lat: number | null;
    lng: number | null;
    recorded_at: string | null;
  }[];
}

export interface WarehouseOverview {
  warehouse: Warehouse;
  shipmentsByStatus: Record<string, number>;
  inbound: Shipment[];
  outbound: Shipment[];
  vehiclesByStatus: Record<string, number>;
  openMaintenance: number;
}
