import request from 'supertest';
import { createApp } from '../src/app';
import { db } from '../src/db';
import { bearer, resetDatabase, seedFixture, Fixture } from './helpers';

const app = createApp();
let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

describe('fleet and maintenance APIs', () => {
  it('lists vehicles and drivers for operations roles', async () => {
    const vehicles = await request(app)
      .get('/api/v1/fleet/vehicles?pageSize=50')
      .set(bearer(fx.users.dispatcher));
    expect(vehicles.status).toBe(200);
    expect(vehicles.body.meta.total).toBe(4);

    const drivers = await request(app)
      .get('/api/v1/fleet/drivers')
      .set(bearer(fx.users.dispatcher));
    expect(drivers.status).toBe(200);
    expect(drivers.body.data[0].full_name).toBeTruthy();
  });

  it('creates and updates vehicles as a fleet admin', async () => {
    const created = await request(app)
      .post('/api/v1/fleet/vehicles')
      .set(bearer(fx.users.admin))
      .send({
        warehouseId: fx.warehouses.hub.id,
        plateNumber: 'TST-NEW-1',
        vehicleType: 'truck',
        capacityWeightKg: 1200,
        capacityVolumeM3: 8,
        odometerKm: 100,
        insuranceExpiresOn: '2030-01-01',
      });
    expect(created.status).toBe(201);

    const patched = await request(app)
      .patch(`/api/v1/fleet/vehicles/${created.body.data.id}`)
      .set(bearer(fx.users.admin))
      .send({ odometerKm: 150, status: 'available' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.odometer_km).toBe(150);

    const forbidden = await request(app)
      .post('/api/v1/fleet/vehicles')
      .set(bearer(fx.users.dispatcher))
      .send({
        warehouseId: fx.warehouses.hub.id,
        plateNumber: 'TST-NEW-2',
        vehicleType: 'van',
        capacityWeightKg: 100,
        capacityVolumeM3: 1,
      });
    expect(forbidden.status).toBe(403);
  });

  it('rejects a driver profile for a non-driver user', async () => {
    const response = await request(app)
      .post('/api/v1/fleet/drivers')
      .set(bearer(fx.users.admin))
      .send({
        userId: fx.users.customer1.id,
        warehouseId: fx.warehouses.hub.id,
        licenseNumber: 'TST-DL-X',
        licenseExpiresOn: '2030-01-01',
        phone: '+919800000099',
      });
    expect(response.status).toBe(422);
  });

  it('schedules maintenance, blocks assignment, then completes it', async () => {
    const scheduled = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set(bearer(fx.users.dispatcher))
      .send({
        vehicleId: fx.vehicles.van2.id,
        maintenanceType: 'preventive',
        description: 'Routine service',
        scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
        odometerKm: 5_000,
        costCents: 100_000,
      });
    expect(scheduled.status).toBe(201);

    const blocked = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(blocked.status).toBe(409);

    const completed = await request(app)
      .patch(`/api/v1/fleet/maintenance/${scheduled.body.data.id}/complete`)
      .set(bearer(fx.users.dispatcher))
      .send({ odometerKm: 5_050, costCents: 120_000 });
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe('completed');

    const assigned = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(assigned.status).toBe(200);
  });

  it('refuses maintenance for a vehicle that is in use', async () => {
    const response = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set(bearer(fx.users.dispatcher))
      .send({
        vehicleId: fx.vehicles.truck.id,
        maintenanceType: 'repair',
        description: 'Brake repair',
        scheduledAt: new Date().toISOString(),
      });
    expect(response.status).toBe(409);
  });

  it('rejects assignment of a vehicle with expired insurance', async () => {
    await db
      .updateTable('vehicles')
      .set({ insurance_expires_on: '2020-01-01' })
      .where('id', '=', fx.vehicles.van2.id)
      .execute();
    const response = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(response.status).toBe(422);
  });

  it('returns fleet overview counts and latest positions', async () => {
    const response = await request(app)
      .get('/api/v1/fleet/overview')
      .set(bearer(fx.users.dispatcher));
    expect(response.status).toBe(200);
    expect(response.body.data.vehicles.in_use).toBe(2);
    expect(response.body.data.drivers.on_duty).toBe(2);
    expect(response.body.data.positions).toHaveLength(4);
  });
});
