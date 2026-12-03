import type {
  AnalyticsSummary,
  Driver,
  EtaEstimate,
  FleetOverview,
  FleetReport,
  MaintenanceRecord,
  Notification,
  PageMeta,
  PublicTracking,
  RoutePlan,
  RouteStop,
  Shipment,
  ShipmentDetail,
  TrackingView,
  User,
  Vehicle,
  Warehouse,
  WarehouseOverview,
} from './types';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ?? 'http://localhost:4000/api/v1';

const ACCESS_KEY = 'routesphere.accessToken';
const REFRESH_KEY = 'routesphere.refreshToken';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface LoginResult extends TokenPair {
  user: User;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function readTokens(): TokenPair | null {
  if (typeof window === 'undefined') return null;
  const accessToken = window.localStorage.getItem(ACCESS_KEY);
  const refreshToken = window.localStorage.getItem(REFRESH_KEY);
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

export function writeTokens(tokens: TokenPair): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCESS_KEY, tokens.accessToken);
  window.localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
}

export function clearTokens(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

function notifySessionExpired(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('routesphere:session-expired'));
  }
}

function toQuery(params?: Record<string, unknown>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

interface Envelope<T> {
  data: T;
  meta?: PageMeta;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; details?: unknown; requestId?: string };
}

async function parseError(response: Response): Promise<ApiError> {
  let body: ErrorEnvelope | undefined;
  try {
    body = (await response.json()) as ErrorEnvelope;
  } catch {
    body = undefined;
  }
  return new ApiError(
    response.status,
    body?.error?.code ?? `HTTP_${response.status}`,
    body?.error?.message ?? response.statusText ?? 'Request failed',
    body?.error?.details,
    body?.error?.requestId,
  );
}

let refreshInFlight: Promise<TokenPair | null> | null = null;

async function refreshTokens(): Promise<TokenPair | null> {
  const tokens = readTokens();
  if (!tokens) return null;

  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        });
        if (!response.ok) {
          clearTokens();
          notifySessionExpired();
          return null;
        }
        const body = (await response.json()) as Envelope<LoginResult>;
        writeTokens(body.data);
        return body.data;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  auth?: boolean;
  retryOn401?: boolean;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<Envelope<T>> {
  const { body, auth = true, retryOn401 = true, headers, ...rest } = options;
  const tokens = auth ? readTokens() : null;

  const requestHeaders: Record<string, string> = {
    accept: 'application/json',
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...((headers as Record<string, string>) ?? {}),
  };
  if (tokens) requestHeaders.authorization = `Bearer ${tokens.accessToken}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the RouteSphere API. Is it running?');
  }

  if (response.status === 401 && auth && retryOn401) {
    const refreshed = await refreshTokens();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, retryOn401: false });
    }
  }

  if (!response.ok) {
    throw await parseError(response);
  }

  if (response.status === 204) {
    return { data: undefined as T };
  }
  return (await response.json()) as Envelope<T>;
}

export const authApi = {
  async login(email: string, password: string): Promise<LoginResult> {
    const result = await apiFetch<LoginResult>('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password },
    });
    writeTokens(result.data);
    return result.data;
  },
  async register(input: {
    email: string;
    password: string;
    fullName: string;
    role: string;
    phone?: string;
  }): Promise<User> {
    const result = await apiFetch<User>('/auth/register', {
      method: 'POST',
      body: input,
    });
    return result.data;
  },
  async me(): Promise<User> {
    const result = await apiFetch<User>('/auth/me');
    return result.data;
  },
  async logout(): Promise<void> {
    const tokens = readTokens();
    clearTokens();
    if (!tokens) return;
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      });
    } catch {
      // Best-effort revocation; local session is already cleared.
    }
  },
};

export interface UserSummary {
  id: string;
  email: string;
  full_name: string;
  role: string;
  phone: string | null;
  is_active: boolean;
}

export const usersApi = {
  list(params: Record<string, unknown> = {}) {
    return apiFetch<UserSummary[]>(`/auth/users${toQuery(params)}`);
  },
};

export const shipmentsApi = {
  list(params: Record<string, unknown> = {}) {
    return apiFetch<Shipment[]>(`/shipments${toQuery(params)}`);
  },
  get(id: string) {
    return apiFetch<ShipmentDetail>(`/shipments/${id}`);
  },
  create(body: Record<string, unknown>) {
    return apiFetch<ShipmentDetail>('/shipments', { method: 'POST', body });
  },
  update(id: string, body: Record<string, unknown>) {
    return apiFetch<ShipmentDetail>(`/shipments/${id}`, { method: 'PATCH', body });
  },
  assign(id: string, body: { driverId: string; vehicleId: string }) {
    return apiFetch<ShipmentDetail>(`/shipments/${id}/assign`, { method: 'POST', body });
  },
  changeStatus(id: string, body: { status: string; version: number; reason?: string }) {
    return apiFetch<ShipmentDetail>(`/shipments/${id}/status`, { method: 'POST', body });
  },
  cancel(id: string, reason: string) {
    return apiFetch<ShipmentDetail>(`/shipments/${id}/cancel`, { method: 'POST', body: { reason } });
  },
  proof(id: string, body: Record<string, unknown>) {
    return apiFetch<ShipmentDetail>(`/shipments/${id}/proof`, { method: 'POST', body });
  },
  tracking(id: string, includeHistory = false) {
    return apiFetch<TrackingView>(
      `/shipments/${id}/tracking${toQuery({ includeHistory: includeHistory ? 'true' : 'false' })}`,
    );
  },
  label(id: string) {
    return apiFetch<{ id: string; tracking_number: string; carrier: string; label_url: string }>(
      `/shipments/${id}/label`,
      { method: 'POST' },
    );
  },
  analytics() {
    return apiFetch<AnalyticsSummary>('/shipments/analytics/summary');
  },
};

export const publicApi = {
  track(reference: string, phone: string) {
    return apiFetch<PublicTracking>(
      `/public/track/${encodeURIComponent(reference)}${toQuery({ phone })}`,
      { auth: false },
    );
  },
};

export const fleetApi = {
  vehicles(params: Record<string, unknown> = {}) {
    return apiFetch<Vehicle[]>(`/fleet/vehicles${toQuery(params)}`);
  },
  createVehicle(body: Record<string, unknown>) {
    return apiFetch<Vehicle>('/fleet/vehicles', { method: 'POST', body });
  },
  updateVehicle(id: string, body: Record<string, unknown>) {
    return apiFetch<Vehicle>(`/fleet/vehicles/${id}`, { method: 'PATCH', body });
  },
  drivers(params: Record<string, unknown> = {}) {
    return apiFetch<Driver[]>(`/fleet/drivers${toQuery(params)}`);
  },
  createDriver(body: Record<string, unknown>) {
    return apiFetch<Driver>('/fleet/drivers', { method: 'POST', body });
  },
  updateDriver(id: string, body: Record<string, unknown>) {
    return apiFetch<Driver>(`/fleet/drivers/${id}`, { method: 'PATCH', body });
  },
  maintenance(params: Record<string, unknown> = {}) {
    return apiFetch<MaintenanceRecord[]>(`/fleet/maintenance${toQuery(params)}`);
  },
  scheduleMaintenance(body: Record<string, unknown>) {
    return apiFetch<MaintenanceRecord>('/fleet/maintenance', { method: 'POST', body });
  },
  completeMaintenance(id: string, body: Record<string, unknown>) {
    return apiFetch<MaintenanceRecord>(`/fleet/maintenance/${id}/complete`, {
      method: 'PATCH',
      body,
    });
  },
  overview() {
    return apiFetch<FleetOverview>('/fleet/overview');
  },
};

export const warehousesApi = {
  list(params: Record<string, unknown> = {}) {
    return apiFetch<Warehouse[]>(`/warehouses${toQuery(params)}`);
  },
  overview(id: string) {
    return apiFetch<WarehouseOverview>(`/warehouses/${id}/overview`);
  },
};

export const routesApi = {
  optimize(body: Record<string, unknown>) {
    return apiFetch<{ plan: RoutePlan; optimization: Record<string, unknown> }>(
      '/routes/optimize',
      { method: 'POST', body },
    );
  },
  get(id: string) {
    return apiFetch<{ plan: RoutePlan; stops: RouteStop[]; shipment: ShipmentDetail }>(
      `/routes/${id}`,
    );
  },
};

export const trackingApi = {
  fleetReport() {
    return apiFetch<FleetReport>('/tracking/fleet-report');
  },
  position(vehicleId: string) {
    return apiFetch<Record<string, unknown>>(`/tracking/vehicles/${vehicleId}/position`);
  },
  eta(shipmentId: string) {
    return apiFetch<EtaEstimate>(`/tracking/shipments/${shipmentId}/eta`);
  },
};

export const notificationsApi = {
  list(params: Record<string, unknown> = {}) {
    return apiFetch<Notification[]>(`/notifications${toQuery(params)}`);
  },
  stats() {
    return apiFetch<Record<string, number>>('/notifications/stats');
  },
  retry(id: string) {
    return apiFetch<Notification>(`/notifications/${id}/retry`, { method: 'POST' });
  },
};

export const integrationsApi = {
  status() {
    return apiFetch<Record<string, string>>('/integrations/status', { auth: false });
  },
  geocode(address: string) {
    return apiFetch<Record<string, unknown>>('/integrations/geocode', {
      method: 'POST',
      body: { address },
    });
  },
};
