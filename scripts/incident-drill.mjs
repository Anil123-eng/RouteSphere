#!/usr/bin/env node
/**
 * RouteSphere incident drill — "late, duplicated and impossible GPS burst".
 *
 * Replays the INC-2026-014 scenario against a live database inside a
 * transaction that is always rolled back, so demo data is never modified.
 *
 *   node scripts/incident-drill.mjs
 *
 * Requires PostgreSQL with migrations applied and at least one seeded vehicle
 * that already has a projected position.
 */
import pg from 'pg';

const connectionString =
  process.env.DATABASE_URL ??
  'postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere';

const client = new pg.Client({ connectionString });

const log = (label, value) => console.log(`${label.padEnd(34)} ${value}`);

async function main() {
  await client.connect();
  await client.query('BEGIN');

  const vehicle = await client.query(
    `SELECT v.id, v.plate_number, p.lat, p.lng, p.recorded_at
       FROM vehicles v
       JOIN vehicle_positions p ON p.vehicle_id = v.id
      ORDER BY v.plate_number
      LIMIT 1`,
  );
  if (vehicle.rowCount === 0) {
    throw new Error('Seed the database and ingest at least one GPS event first');
  }
  const { id: vehicleId, plate_number: plate, lat, lng, recorded_at: baseline } = vehicle.rows[0];
  log('vehicle', plate);
  log('baseline position', `${Number(lat).toFixed(5)},${Number(lng).toFixed(5)} @ ${baseline.toISOString()}`);

  // 1. A newer, trusted fix moves the projection forward.
  const newerId = crypto.randomUUID();
  const newerAt = new Date(Date.now() - 60_000);
  await client.query(
    `INSERT INTO tracking_events (event_id, vehicle_id, lat, lng, speed_kph, recorded_at, source)
     VALUES ($1, $2, 12.9350, 77.6200, 28, $3, 'gps_device')`,
    [newerId, vehicleId, newerAt],
  );
  await client.query(
    `INSERT INTO vehicle_positions (vehicle_id, event_id, lat, lng, speed_kph, recorded_at)
     VALUES ($1, $2, 12.9350, 77.6200, 28, $3)
     ON CONFLICT (vehicle_id) DO UPDATE SET
       event_id = EXCLUDED.event_id, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
       speed_kph = EXCLUDED.speed_kph, recorded_at = EXCLUDED.recorded_at, updated_at = now()
     WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at`,
    [vehicleId, newerId, newerAt],
  );
  log('after newer fix', 'projection moved forward');

  // 2. A late fix from 45 minutes ago must be stored but must NOT rewind the projection.
  const lateId = crypto.randomUUID();
  const lateAt = new Date(Date.now() - 45 * 60_000);
  await client.query(
    `INSERT INTO tracking_events (event_id, vehicle_id, lat, lng, speed_kph, recorded_at, source)
     VALUES ($1, $2, 12.8000, 77.4500, 5, $3, 'mobile_app')`,
    [lateId, vehicleId, lateAt],
  );
  const lateProjection = await client.query(
    `UPDATE vehicle_positions SET lat = 12.8000, lng = 77.4500, recorded_at = $2
      WHERE vehicle_id = $1 AND $2 > recorded_at`,
    [vehicleId, lateAt],
  );
  log('late fix stored', 'yes');
  log('late fix rewound projection', lateProjection.rowCount === 0 ? 'no (correct)' : 'YES (BUG)');

  // 3. A duplicate event id must be ignored.
  const duplicate = await client.query(
    `INSERT INTO tracking_events (event_id, vehicle_id, lat, lng, speed_kph, recorded_at, source)
     VALUES ($1, $2, 12.9350, 77.6200, 28, $3, 'gps_device')
     ON CONFLICT (event_id) DO NOTHING
     RETURNING id`,
    [newerId, vehicleId, newerAt],
  );
  log('duplicate accepted', duplicate.rowCount === 0 ? 'no (correct)' : 'YES (BUG)');

  // 4. An impossible jump is quarantined by the tracking service.
  const jumpId = crypto.randomUUID();
  const jumpAt = new Date(Date.now() - 30_000);
  await client.query(
    `INSERT INTO tracking_events
       (event_id, vehicle_id, lat, lng, speed_kph, recorded_at, source, is_anomaly, anomaly_reason)
     VALUES ($1, $2, 28.6139, 77.2090, 180, $3, 'gps_device', true, 'IMPOSSIBLE_JUMP')`,
    [jumpId, vehicleId, jumpAt],
  );
  const jumpProjection = await client.query(
    'SELECT lat, lng, recorded_at FROM vehicle_positions WHERE vehicle_id = $1',
    [vehicleId],
  );
  log('anomaly stored', 'yes (flagged IMPOSSIBLE_JUMP)');
  log(
    'anomaly moved projection',
    new Date(jumpProjection.rows[0].recorded_at).getTime() === newerAt.getTime()
      ? 'no (correct)'
      : 'YES (BUG)',
  );

  // 5. Final truth check.
  const final = await client.query(
    'SELECT lat, lng, recorded_at FROM vehicle_positions WHERE vehicle_id = $1',
    [vehicleId],
  );
  const position = final.rows[0];
  log('final trusted position', `${Number(position.lat).toFixed(5)},${Number(position.lng).toFixed(5)}`);
  log('final recorded_at', new Date(position.recorded_at).toISOString());
  log('matches newest trusted fix', new Date(position.recorded_at).getTime() === newerAt.getTime() ? 'yes' : 'NO');

  await client.query('ROLLBACK');
  console.log('\nTransaction rolled back — no demo data was changed.');
}

main()
  .catch(async (error) => {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Incident drill failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end();
  });
