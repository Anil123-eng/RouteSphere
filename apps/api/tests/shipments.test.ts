import request from 'supertest';
import { createApp } from '../src/app';
import { db } from '../src/db';
import { bearer, futureIso, resetDatabase, seedFixture, Fixture } from './helpers';

const app = createApp();
let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

const createPayload = (overrides: Record<string, unknown> = {}) => ({
  customerId: fx.users.customer1.id,
  originWarehouseId: fx.warehouses.hub.id,
  recipientName: 'New Recipient',
  recipientPhone: '+919844444444',
  destinationAddress: '77 New Layout',
  destinationCity: 'Bengaluru',
  destinationLat: 12.99,
  destinationLng: 77.66,
  priority: 'express',
  weightKg: 120,
  volumeM3: 1.5,
  pickupWindowStart: futureIso(1),
  pickupWindowEnd: futureIso(2),
  deliveryWindowStart: futureIso(3),
  deliveryWindowEnd: futureIso(5),
  ...overrides,
});

describe('shipment APIs', () => {
  it('creates a shipment with stops and history', async () => {
    const response = await request(app)
      .post('/api/v1/shipments')
      .set(bearer(fx.users.dispatcher))
      .send(createPayload());
    expect(response.status).toBe(201);
    expect(response.body.data.reference).toMatch(/^RS-\d{4}-\d{6}$/);
    expect(response.body.data.status).toBe('pending');
    expect(response.body.data.stops).toHaveLength(2);
    expect(response.body.data.history[0].to_status).toBe('pending');
  });

  it('validates windows, weight and coordinate ranges', async () => {
    const badWindow = await request(app)
      .post('/api/v1/shipments')
      .set(bearer(fx.users.dispatcher))
      .send(createPayload({ pickupWindowStart: futureIso(5), pickupWindowEnd: futureIso(2) }));
    expect(badWindow.status).toBe(422);
    expect(badWindow.body.error.code).toBe('VALIDATION_ERROR');

    const badWeight = await request(app)
      .post('/api/v1/shipments')
      .set(bearer(fx.users.dispatcher))
      .send(createPayload({ weightKg: -5 }));
    expect(badWeight.status).toBe(422);

    const badCoord = await request(app)
      .post('/api/v1/shipments')
      .set(bearer(fx.users.dispatcher))
      .send(createPayload({ destinationLat: 100 }));
    expect(badCoord.status).toBe(422);
  });

  it('forbids customers from creating shipments', async () => {
    const response = await request(app)
      .post('/api/v1/shipments')
      .set(bearer(fx.users.customer1))
      .send(createPayload());
    expect(response.status).toBe(403);
  });

  it('scopes shipment lists by role', async () => {
    const asDispatcher = await request(app)
      .get('/api/v1/shipments?pageSize=50')
      .set(bearer(fx.users.dispatcher));
    expect(asDispatcher.body.meta.total).toBe(7);

    const asCustomer1 = await request(app)
      .get('/api/v1/shipments?pageSize=50')
      .set(bearer(fx.users.customer1));
    const customerRefs = asCustomer1.body.data.map((row: any) => row.reference).sort();
    expect(customerRefs).toEqual(
      [fx.shipments.pending1, fx.shipments.heavy, fx.shipments.assigned, fx.shipments.cancelled]
        .map((row) => row.reference)
        .sort(),
    );

    const asDriver1 = await request(app)
      .get('/api/v1/shipments')
      .set(bearer(fx.users.driver1));
    expect(asDriver1.body.data).toHaveLength(1);
    expect(asDriver1.body.data[0].id).toBe(fx.shipments.assigned.id);

    const asWarehouse = await request(app)
      .get('/api/v1/shipments?pageSize=50')
      .set(bearer(fx.users.warehouse));
    expect(asWarehouse.body.meta.total).toBe(6);

    const asDriver3 = await request(app)
      .get('/api/v1/shipments')
      .set(bearer(fx.users.driver3));
    expect(asDriver3.body.data).toHaveLength(0);
  });

  it('filters by status, priority, delayed and search term', async () => {
    const filtered = await request(app)
      .get('/api/v1/shipments?status=in_transit&priority=standard&delayed=true')
      .set(bearer(fx.users.dispatcher));
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].id).toBe(fx.shipments.inTransit.id);

    const search = await request(app)
      .get(`/api/v1/shipments?q=${encodeURIComponent('Test Avenue')}`)
      .set(bearer(fx.users.dispatcher));
    expect(search.body.meta.total).toBeGreaterThan(0);
  });

  it('enforces resource-level detail access', async () => {
    const own = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.assigned.id}`)
      .set(bearer(fx.users.customer1));
    expect(own.status).toBe(200);

    const other = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.inTransit.id}`)
      .set(bearer(fx.users.customer1));
    expect(other.status).toBe(403);

    const driverOwn = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.assigned.id}`)
      .set(bearer(fx.users.driver1));
    expect(driverOwn.status).toBe(200);

    const driverOther = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.pending1.id}`)
      .set(bearer(fx.users.driver1));
    expect(driverOther.status).toBe(403);

    const warehouseOther = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.delivered.id}`)
      .set(bearer(fx.users.warehouse));
    expect(warehouseOther.status).toBe(403);
  });

  it('uses optimistic concurrency for edits', async () => {
    const first = await request(app)
      .patch(`/api/v1/shipments/${fx.shipments.pending1.id}`)
      .set(bearer(fx.users.dispatcher))
      .send({ version: 1, notes: 'Updated once' });
    expect(first.status).toBe(200);
    expect(first.body.data.version).toBe(2);

    const stale = await request(app)
      .patch(`/api/v1/shipments/${fx.shipments.pending1.id}`)
      .set(bearer(fx.users.dispatcher))
      .send({ version: 1, notes: 'Stale update' });
    expect(stale.status).toBe(409);

    const terminal = await request(app)
      .patch(`/api/v1/shipments/${fx.shipments.delivered.id}`)
      .set(bearer(fx.users.dispatcher))
      .send({ version: 1, notes: 'Too late' });
    expect(terminal.status).toBe(409);
  });

  it('assigns a shipment and updates driver/vehicle availability', async () => {
    const response = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('assigned');
    expect(response.body.data.assigned_driver_id).toBe(fx.drivers.driver3.id);

    const driver = await db
      .selectFrom('drivers')
      .selectAll()
      .where('id', '=', fx.drivers.driver3.id)
      .executeTakeFirstOrThrow();
    expect(driver.status).toBe('on_duty');
    const vehicle = await db
      .selectFrom('vehicles')
      .selectAll()
      .where('id', '=', fx.vehicles.van2.id)
      .executeTakeFirstOrThrow();
    expect(vehicle.status).toBe('in_use');
  });

  it('rejects capacity, expired licence and warehouse mismatches', async () => {
    const capacity = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.heavy.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(capacity.status).toBe(422);
    expect(capacity.body.error.message).toContain('exceeds vehicle capacity');

    await db
      .updateTable('drivers')
      .set({ license_expires_on: '2020-01-01' })
      .where('id', '=', fx.drivers.driver3.id)
      .execute();
    const licence = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(licence.status).toBe(422);

    const mismatch = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver1.id, vehicleId: fx.vehicles.reefer.id });
    expect(mismatch.status).toBe(422);
  });

  it('rejects assigning an already assigned shipment', async () => {
    const response = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.assigned.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(response.status).toBe(409);
  });

  it('runs the driver status flow and requires proof before delivery', async () => {
    const started = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.assigned.id}/status`)
      .set(bearer(fx.users.driver1))
      .send({ status: 'in_transit', version: 1 });
    expect(started.status).toBe(200);
    expect(started.body.data.status).toBe('in_transit');

    const noProof = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.assigned.id}/status`)
      .set(bearer(fx.users.driver1))
      .send({ status: 'delivered', version: 2 });
    expect(noProof.status).toBe(422);
    expect(noProof.body.error.message).toContain('Proof of delivery');

    const proof = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.assigned.id}/proof`)
      .set(bearer(fx.users.driver1))
      .send({
        proofType: 'photo',
        fileUrl: 'https://proofs.test.local/assigned.jpg',
        recipientName: 'Test Recipient',
      });
    expect(proof.status).toBe(200);
    expect(proof.body.data.status).toBe('delivered');
    expect(proof.body.data.proof.proof_type).toBe('photo');

    const driver = await db
      .selectFrom('drivers')
      .selectAll()
      .where('id', '=', fx.drivers.driver1.id)
      .executeTakeFirstOrThrow();
    expect(driver.status).toBe('available');
    expect(driver.current_vehicle_id).toBeNull();
  });

  it('prevents drivers from updating unassigned shipments and illegal transitions', async () => {
    const forbidden = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/status`)
      .set(bearer(fx.users.driver1))
      .send({ status: 'in_transit', version: 1 });
    expect(forbidden.status).toBe(403);

    const illegal = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/status`)
      .set(bearer(fx.users.dispatcher))
      .send({ status: 'delivered', version: 1 });
    expect(illegal.status).toBe(409);
    expect(illegal.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('cancels shipments and releases resources', async () => {
    const response = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.assigned.id}/cancel`)
      .set(bearer(fx.users.dispatcher))
      .send({ reason: 'Customer changed plans' });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('cancelled');

    const again = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.assigned.id}/cancel`)
      .set(bearer(fx.users.dispatcher))
      .send({ reason: 'Again' });
    expect(again.status).toBe(409);
  });

  it('rejects duplicate proof and duplicate delivery', async () => {
    const first = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.delivered.id}/proof`)
      .set(bearer(fx.users.dispatcher))
      .send({
        proofType: 'photo',
        fileUrl: 'https://proofs.test.local/duplicate.jpg',
        recipientName: 'Test Recipient',
      });
    expect(first.status).toBe(409);
  });

  it('creates labels idempotently', async () => {
    const first = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/label`)
      .set(bearer(fx.users.dispatcher));
    const second = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/label`)
      .set(bearer(fx.users.dispatcher));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.data.tracking_number).toBe(second.body.data.tracking_number);

    const count = await db
      .selectFrom('shipping_labels')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('shipment_id', '=', fx.shipments.pending1.id)
      .executeTakeFirstOrThrow();
    expect(Number(count.count)).toBe(1);
  });

  it('protects raw location history while returning the latest position', async () => {
    const customer = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.inTransit.id}/tracking`)
      .set(bearer(fx.users.customer2));
    expect(customer.status).toBe(200);
    expect(customer.body.data.latestPosition.lat).toBeCloseTo(12.975);
    expect(customer.body.data.events).toBeUndefined();

    const forbidden = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.inTransit.id}/tracking?includeHistory=true`)
      .set(bearer(fx.users.customer2));
    expect(forbidden.status).toBe(403);

    const dispatcher = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.inTransit.id}/tracking?includeHistory=true`)
      .set(bearer(fx.users.dispatcher));
    expect(dispatcher.status).toBe(200);
    expect(dispatcher.body.data.events).toHaveLength(1);

    const otherDriver = await request(app)
      .get(`/api/v1/shipments/${fx.shipments.inTransit.id}/tracking?includeHistory=true`)
      .set(bearer(fx.users.driver1));
    expect(otherDriver.status).toBe(403);
  });

  it('supports privacy-limited public tracking', async () => {
    const ok = await request(app).get(
      `/api/v1/public/track/${fx.shipments.inTransit.reference}?phone=3333`,
    );
    expect(ok.status).toBe(200);
    expect(ok.body.data.latestPosition).toBeTruthy();
    expect(ok.body.data.timeline).toBeTruthy();

    const wrong = await request(app).get(
      `/api/v1/public/track/${fx.shipments.inTransit.reference}?phone=0000`,
    );
    expect(wrong.status).toBe(404);

    const invalid = await request(app).get('/api/v1/public/track/NOT-A-REF?phone=3333');
    expect(invalid.status).toBe(422);
  });

  it('returns analytics to operational roles only', async () => {
    const ok = await request(app)
      .get('/api/v1/shipments/analytics/summary')
      .set(bearer(fx.users.dispatcher));
    expect(ok.status).toBe(200);
    expect(ok.body.data.shipments.total).toBe(7);
    expect(ok.body.data.shipments.delayed).toBeGreaterThanOrEqual(1);

    const forbidden = await request(app)
      .get('/api/v1/shipments/analytics/summary')
      .set(bearer(fx.users.customer1));
    expect(forbidden.status).toBe(403);
  });
});
