import request from 'supertest';
import { createApp } from '../src/app';
import { bearer, resetDatabase, seedFixture, Fixture } from './helpers';

const app = createApp();
let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

describe('role and resource security', () => {
  it('blocks customers from operational fleet and warehouse data', async () => {
    const fleet = await request(app)
      .get('/api/v1/fleet/vehicles')
      .set(bearer(fx.users.customer1));
    expect(fleet.status).toBe(403);

    const maintenance = await request(app)
      .get('/api/v1/fleet/maintenance')
      .set(bearer(fx.users.customer1));
    expect(maintenance.status).toBe(403);

    const createVehicle = await request(app)
      .post('/api/v1/fleet/vehicles')
      .set(bearer(fx.users.customer1))
      .send({
        warehouseId: fx.warehouses.hub.id,
        plateNumber: 'HACK-1',
        vehicleType: 'van',
        capacityWeightKg: 100,
        capacityVolumeM3: 1,
      });
    expect(createVehicle.status).toBe(403);
  });

  it('restricts warehouse creation to fleet admins', async () => {
    const payload = {
      name: 'New Depot',
      code: 'NEW-1',
      addressLine: '9 New Road',
      city: 'Bengaluru',
      lat: 12.9,
      lng: 77.5,
    };
    const forbidden = await request(app)
      .post('/api/v1/warehouses')
      .set(bearer(fx.users.dispatcher))
      .send(payload);
    expect(forbidden.status).toBe(403);

    const allowed = await request(app)
      .post('/api/v1/warehouses')
      .set(bearer(fx.users.admin))
      .send(payload);
    expect(allowed.status).toBe(201);
  });

  it('prevents customers from reading another customer shipment', async () => {
    const response = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.inTransit.id}`)
      .set(bearer(fx.users.customer1));
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('prevents drivers from reading other vehicles live position', async () => {
    const own = await request(app)
      .get(`/api/v1/tracking/vehicles/${fx.vehicles.van1.id}/position`)
      .set(bearer(fx.users.driver1));
    // No position exists for van1 in the fixture; authorization passes first.
    expect(own.status).toBe(404);

    const other = await request(app)
      .get(`/api/v1/tracking/vehicles/${fx.vehicles.truck.id}/position`)
      .set(bearer(fx.users.driver1));
    expect(other.status).toBe(403);
  });

  it('does not expose sensitive fields on the public tracking page', async () => {
    const response = await request(app).get(
      `/api/v1/public/track/${fx.shipments.inTransit.reference}?phone=3333`,
    );
    expect(response.status).toBe(200);
    const body = JSON.stringify(response.body);
    expect(body).not.toContain(fx.shipments.inTransit.recipient_phone);
    expect(body).not.toContain('driver');
    expect(body).not.toContain('customer_id');
  });

  it('requires authentication for all business APIs', async () => {
    for (const path of [
      '/api/v1/shipments',
      '/api/v1/fleet/vehicles',
      '/api/v1/warehouses',
      '/api/v1/tracking/fleet-report',
      '/api/v1/notifications',
    ]) {
      const response = await request(app).get(path);
      expect(response.status).toBe(401);
    }
  });

  it('limits notification access to dispatch and fleet roles', async () => {
    const dispatcher = await request(app)
      .get('/api/v1/notifications')
      .set(bearer(fx.users.dispatcher));
    expect(dispatcher.status).toBe(200);

    const customer = await request(app)
      .get('/api/v1/notifications')
      .set(bearer(fx.users.customer1));
    expect(customer.status).toBe(403);

    const driver = await request(app)
      .get('/api/v1/notifications')
      .set(bearer(fx.users.driver1));
    expect(driver.status).toBe(403);
  });

  it('only allows fleet admins to retry dead notifications', async () => {
    const failed = await request(app)
      .get('/api/v1/notifications?status=failed')
      .set(bearer(fx.users.admin));
    expect(failed.body.data).toHaveLength(1);
    const id = failed.body.data[0].id;

    const dispatcher = await request(app)
      .post(`/api/v1/notifications/${id}/retry`)
      .set(bearer(fx.users.dispatcher));
    expect(dispatcher.status).toBe(403);

    const admin = await request(app)
      .post(`/api/v1/notifications/${id}/retry`)
      .set(bearer(fx.users.admin));
    expect(admin.status).toBe(200);
    expect(admin.body.data.status).toBe('queued');
    expect(admin.body.data.attempts).toBe(0);
  });
});
