import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { env } from '../config/env';
import { Database } from './types';

// PostgreSQL returns NUMERIC as string by default. RouteSphere stores weights,
// distances and money in NUMERIC for exactness, and converts to JS numbers at
// the driver boundary so API payloads stay strongly typed.
pg.types.setTypeParser(1700, (value) => (value === null ? null : Number.parseFloat(value)));
pg.types.setTypeParser(20, (value) => Number.parseInt(value, 10));

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: env.isTest ? 5 : 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool }),
});

export async function closeDb(): Promise<void> {
  await db.destroy();
}
