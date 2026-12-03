import { env } from '../config/env';
import { fetchJson } from './http';

export interface TrackingPosition {
  vehicleId: string;
  lat: number;
  lng: number;
  speedKph: number;
  headingDeg: number | null;
  accuracyM: number | null;
  recordedAt: string;
  eventId: string;
}

export interface EtaResult {
  shipmentId: string;
  distanceKm: number;
  etaMinutes: number;
  estimatedArrival: string;
  late: boolean;
  confidence: 'low' | 'medium' | 'high';
  provider: string;
}

const headers = () => ({ 'x-api-key': env.trackingApiKey });

export const trackingClient = {
  async latestPosition(vehicleId: string): Promise<TrackingPosition | null> {
    try {
      return await fetchJson<TrackingPosition>(
        `${env.trackingServiceUrl}/v1/vehicles/${vehicleId}/position`,
        { headers: headers(), maxRetries: 1 },
      );
    } catch (error: any) {
      if (error?.status === 404) return null;
      throw error;
    }
  },

  async eta(shipmentId: string): Promise<EtaResult> {
    return fetchJson<EtaResult>(`${env.trackingServiceUrl}/v1/shipments/${shipmentId}/eta`, {
      headers: headers(),
      maxRetries: 1,
    });
  },

  async fleetReport(): Promise<Record<string, unknown>> {
    return fetchJson<Record<string, unknown>>(`${env.trackingServiceUrl}/v1/fleet/report`, {
      headers: headers(),
      maxRetries: 1,
    });
  },
};
