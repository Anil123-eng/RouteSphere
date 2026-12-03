import { db } from '../db';
import { Shipment, User } from '../db/types';
import { ForbiddenError } from './errors';

export const currentUser = (res: { locals: Record<string, any> }): User => res.locals.user as User;

export async function driverForUser(userId: string) {
  return db.selectFrom('drivers').selectAll().where('user_id', '=', userId).executeTakeFirst();
}

export async function canViewShipment(shipment: Shipment, user: User): Promise<boolean> {
  if (user.role === 'fleet_admin' || user.role === 'dispatcher') return true;
  if (user.role === 'customer') return shipment.customer_id === user.id;
  if (user.role === 'warehouse_operator') {
    return Boolean(user.warehouse_id && shipment.origin_warehouse_id === user.warehouse_id);
  }
  if (user.role === 'driver') {
    const driver = await driverForUser(user.id);
    return Boolean(driver && shipment.assigned_driver_id === driver.id);
  }
  return false;
}

export async function assertCanViewShipment(shipment: Shipment, user: User): Promise<void> {
  if (!(await canViewShipment(shipment, user))) {
    throw new ForbiddenError('You do not have access to this shipment');
  }
}

export function canViewRawLocationHistory(user: User): boolean {
  return user.role === 'dispatcher' || user.role === 'fleet_admin' || user.role === 'driver';
}
