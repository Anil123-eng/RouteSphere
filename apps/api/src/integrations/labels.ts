import crypto from 'node:crypto';
import { env } from '../config/env';
import { fetchJson } from './http';

export interface LabelResult {
  carrier: string;
  trackingNumber: string;
  labelUrl: string;
  provider: string;
}

/**
 * Shipping-label provider integration. The default is a clearly-labelled local
 * mock; a real provider URL can be configured without changing call sites.
 */
export const labelClient = {
  async createLabel(input: {
    shipmentId: string;
    reference: string;
    recipientName: string;
    destinationCity: string;
  }): Promise<LabelResult> {
    if (!env.labelProviderUrl) {
      return {
        carrier: 'RouteSphere Sandbox Logistics',
        trackingNumber: `RSS${input.reference.replace(/[^0-9]/g, '').slice(-8)}${crypto
          .randomInt(100, 999)
          .toString()}`,
        labelUrl: `https://labels.sandbox.routesphere.local/${input.reference}.pdf`,
        provider: 'sandbox-mock',
      };
    }
    return fetchJson<LabelResult>(`${env.labelProviderUrl.replace(/\/$/, '')}/labels`, {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { authorization: `Bearer ${env.labelProviderKey}` },
      idempotencyKey: `label-${input.shipmentId}`,
    });
  },
};
