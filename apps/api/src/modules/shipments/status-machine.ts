export type ShipmentStatus =
  | 'pending'
  | 'assigned'
  | 'in_transit'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  pending: ['assigned', 'cancelled'],
  assigned: ['pending', 'in_transit', 'failed', 'cancelled'],
  in_transit: ['delivered', 'failed', 'cancelled'],
  delivered: [],
  failed: ['pending', 'in_transit', 'cancelled'],
  cancelled: [],
};

export const TERMINAL_STATUSES: ShipmentStatus[] = ['delivered', 'cancelled'];

export function canTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return SHIPMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: ShipmentStatus, to: ShipmentStatus): void {
  if (!canTransition(from, to)) {
    // Imported lazily to keep this pure module free of framework concerns.
    const { AppError } = require('../../lib/errors');
    throw new AppError(409, 'INVALID_TRANSITION', `Cannot change shipment from ${from} to ${to}`);
  }
}
