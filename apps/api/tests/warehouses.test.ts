import request from 'supertest';
import { createApp } from '../src/app';
import { bearer, resetDatabase, seedFixture, Fixture } from './helpers';

const app = createApp();
let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

describe('warehouse APIs', () => {
  it('lists warehouses for operations roles only', async () => {
    const ok = await request(app)
      .get('/api/v1/warehouses')
      .set(bearer(fx.users.warehouse));
    expect(ok.status).toBe(200);
    expect(ok.body.meta.total).toBe(2);

    const forbidden = await request(app)
      .get('/api/v1/warehouses')
      .set(bearer(fx.users.customer1));
    expect(forbidden.status).toBe(403);
  });

  it('creates warehouses as a fleet admin', async () => {
    const response = await request(app)
      .post('/api/v1/warehouses')
      .set(bearer(fx.users.admin))
      .send({
        name: 'North Depot',
        code: 'TST-NORTH',
        addressLine: '3 North Road',
        city: 'Bengaluru',
        lat: 13.0,
        lng: 77.6,
        timezone: 'Asia/Kolkata',
      });
    expect(response.status).toBe(201);
    expect(response.body.data.code).toBe('TST-NORTH');
  });

  it('returns warehouse workload and inbound/outbound shipments', async () => {
    const response = await request(app)
      .get(`/api/v1/warehouses/${fx.warehouses.hub.id}/overview`)
      .set(bearer(fx.users.warehouse));
    expect(response.status).toBe(200);
    expect(response.body.data.shipmentsByStatus.pending).toBe(2);
    expect(response.body.data.shipmentsByStatus.in_transit).toBe(1);
    expect(response.body.data.inbound.length).toBeGreaterThan(0);
    expect(response.body.data.outbound).toHaveLength(1);
    expect(response.body.data.vehiclesByStatus.in_use).toBe(2);
  });

  it('returns 404 for an unknown warehouse', async () => {
    const response = await request(app)
      .get('/api/v1/warehouses/00000000-0000-4000-8000-000000000000')
      .set(bearer(fx.users.dispatcher));
    expect(response.status).toBe(404);
  });
});
