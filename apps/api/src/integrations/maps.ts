import { env } from '../config/env';
import { IntegrationError, fetchJson } from './http';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface GeocodeResult extends Coordinates {
  formattedAddress: string;
  provider: string;
}

export interface RouteEstimate {
  distanceKm: number;
  durationMin: number;
  provider: string;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

function deterministicCoordinate(address: string): Coordinates {
  let hash = 0;
  for (const char of address.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return {
    lat: 12.8 + ((hash % 1000) / 1000) * 0.35,
    lng: 77.45 + (((hash >> 10) % 1000) / 1000) * 0.4,
  };
}

/**
 * Maps integration. When MAPS_PROVIDER_URL is unset the deterministic local
 * sandbox is used and explicitly labelled so it is never mistaken for a live
 * provider. Production calls use timeout + retry from fetchJson.
 */
export const mapsClient = {
  async geocode(address: string): Promise<GeocodeResult> {
    if (!env.mapsProviderUrl) {
      const coordinate = deterministicCoordinate(address);
      return {
        ...coordinate,
        formattedAddress: address,
        provider: 'sandbox-deterministic',
      };
    }
    const result = await fetchJson<{ lat: number; lng: number; formattedAddress?: string }>(
      `${env.mapsProviderUrl.replace(/\/$/, '')}/geocode?address=${encodeURIComponent(address)}`,
      { headers: { authorization: `Bearer ${env.mapsProviderKey}` } },
    );
    if (!Number.isFinite(result.lat) || !Number.isFinite(result.lng)) {
      throw new IntegrationError('Maps provider returned invalid coordinates', 'BAD_PROVIDER_DATA', false);
    }
    return { ...result, formattedAddress: result.formattedAddress ?? address, provider: 'maps-provider' };
  },

  async estimateRoute(from: Coordinates, to: Coordinates): Promise<RouteEstimate> {
    if (!env.mapsProviderUrl) {
      const distanceKm = Math.round(haversineKm(from, to) * 1.25 * 100) / 100;
      return {
        distanceKm,
        durationMin: Math.max(1, Math.round((distanceKm / 32) * 60)),
        provider: 'sandbox-deterministic',
      };
    }
    return fetchJson<RouteEstimate>(`${env.mapsProviderUrl.replace(/\/$/, '')}/route`, {
      method: 'POST',
      body: JSON.stringify({ from, to }),
      headers: { authorization: `Bearer ${env.mapsProviderKey}` },
    });
  },
};
