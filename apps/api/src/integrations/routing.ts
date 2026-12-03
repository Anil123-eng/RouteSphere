import { env } from '../config/env';
import { fetchJson } from './http';

export interface OptimizeStop {
  id: string;
  address: string;
  lat: number;
  lng: number;
  demandWeightKg?: number;
  windowStart?: string | null;
  windowEnd?: string | null;
  serviceMinutes?: number;
}

export interface OptimizeRequest {
  depot: { lat: number; lng: number; address?: string };
  stops: OptimizeStop[];
  vehicle: { capacityWeightKg: number; maxStops?: number };
  options?: { returnToDepot?: boolean; averageSpeedKph?: number };
}

export const routingClient = {
  async optimize(payload: OptimizeRequest): Promise<Record<string, any>> {
    const result = await fetchJson<{ data: Record<string, any> }>(
      `${env.routingServiceUrl}/v1/optimize`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: { 'x-api-key': env.routingApiKey },
        maxRetries: 1,
      },
    );
    return result.data;
  },
};
