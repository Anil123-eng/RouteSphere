import request from 'supertest';
import { createApp } from '../src/app';
import { db } from '../src/db';
import { routingClient } from '../src/integrations/routing';
import { bearer, resetDatabase, seedFixture, Fixture } from './helpers';

const app = createApp();
let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function mockPlan(shipmentId: string) {
  const stops = await db
    .selectFrom('shipment_stops')
    .selectAll()
    .where('shipment_id', '=', shipmentId)
    .orderBy('sequence')
    .execute();
  return {
    algorithm: 'nearest_neighbor+2opt',
    stops: stops.map((stop, index) => ({
      id: stop.id,
      sequence: index + 1,
      etaAt: new Date(Date.now() + (index + 1) * 900_000).toISOString(),
      distanceFromPrevKm: index === 0 ? 2.5 : 7.5,
      durationFromPrevMin: 10,
    })),
    unassigned: [],
    violations: [],
    totalDistanceKm: 10,
    totalDurationMin: 20,
    returnedToDepot: false,
    improvementKm: 1.2,
    limitations: ['test'],
  };
}

describe('route planning integration', () => {
  it('optimizes and persists a route plan for an assigned shipment', async () => {
    const mock = jest
      .spyOn(routingClient, 'optimize')
      .mockImplementation(async () => mockPlan(fx.shipments.assigned.id));

    const response = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.dispatcher))
      .send({ shipmentId: fx.shipments.assigned.id, averageSpeedKph: 32 });
    expect(response.status).toBe(201);
    expect(response.body.data.plan.total_distance_km).toBe(10);
    expect(response.body.data.optimization.stops).toHaveLength(2);
    expect(mock).toHaveBeenCalledWith(
      expect.objectContaining({
        depot: expect.objectContaining({ lat: fx.warehouses.hub.lat }),
        vehicle: expect.objectContaining({ capacityWeightKg: 500 }),
      }),
    );

    const shipment = await db
      .selectFrom('shipments')
      .select(['route_plan_id', 'version'])
      .where('id', '=', fx.shipments.assigned.id)
      .executeTakeFirstOrThrow();
    expect(shipment.route_plan_id).toBe(response.body.data.plan.id);
    expect(shipment.version).toBe(2);

    const stored = await db
      .selectFrom('route_stops')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('route_plan_id', '=', response.body.data.plan.id)
      .executeTakeFirstOrThrow();
    expect(Number(stored.count)).toBe(2);
  });

  it('requires an assigned driver and vehicle', async () => {
    const response = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.dispatcher))
      .send({ shipmentId: fx.shipments.pending1.id });
    expect(response.status).toBe(422);
    expect(response.body.error.message).toContain('vehicle and driver');
  });

  it('returns a safe 503 when the optimizer is unavailable', async () => {
    jest.spyOn(routingClient, 'optimize').mockRejectedValue(new Error('ECONNREFUSED'));
    const response = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.dispatcher))
      .send({ shipmentId: fx.shipments.assigned.id });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('ROUTE_SERVICE_UNAVAILABLE');
    expect(JSON.stringify(response.body)).not.toContain('ECONNREFUSED');
  });

  it('reports infeasible capacity without creating a plan', async () => {
    const plan = await mockPlan(fx.shipments.assigned.id);
    jest.spyOn(routingClient, 'optimize').mockResolvedValue({
      ...plan,
      stops: [],
      unassigned: [{ id: 'x', reason: 'CAPACITY_EXCEEDED' }],
    });
    const response = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.dispatcher))
      .send({ shipmentId: fx.shipments.assigned.id });
    expect(response.status).toBe(422);
    expect(response.body.error.details.unassigned).toHaveLength(1);
  });

  it('rejects incomplete optimizer responses', async () => {
    jest.spyOn(routingClient, 'optimize').mockResolvedValue({
      stops: [],
      unassigned: [],
      totalDistanceKm: 1,
      totalDurationMin: 1,
    });
    const response = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.dispatcher))
      .send({ shipmentId: fx.shipments.assigned.id });
    expect(response.status).toBe(502);
  });

  it('forbids customers from planning routes and reads a stored plan', async () => {
    jest.spyOn(routingClient, 'optimize').mockImplementation(async () => mockPlan(fx.shipments.assigned.id));
    const created = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.dispatcher))
      .send({ shipmentId: fx.shipments.assigned.id });

    const forbidden = await request(app)
      .post('/api/v1/routes/optimize')
      .set(bearer(fx.users.customer1))
      .send({ shipmentId: fx.shipments.assigned.id });
    expect(forbidden.status).toBe(403);

    const read = await request(app)
      .get(`/api/v1/routes/${created.body.data.plan.id}`)
      .set(bearer(fx.users.dispatcher));
    expect(read.status).toBe(200);
    expect(read.body.data.stops).toHaveLength(2);
    expect(read.body.data.shipment.id).toBe(fx.shipments.assigned.id);
  });
});
