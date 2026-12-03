import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const DEFAULT_URL =
  'postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere_test';

function adminUrl(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = '/postgres';
  return parsed.toString();
}

export default async function globalSetup(): Promise<void> {
  const databaseUrl = process.env.TEST_DATABASE_URL ?? DEFAULT_URL;
  const dbName = new URL(databaseUrl).pathname.replace(/^\//, '');
  const client = new pg.Client({ connectionString: adminUrl(databaseUrl) });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    }
  } finally {
    await client.end();
  }

  const testClient = new pg.Client({ connectionString: databaseUrl });
  await testClient.connect();
  try {
    await testClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const dir = path.resolve(__dirname, '../db/migrations');
    const files = (await fs.readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = await fs.readFile(path.join(dir, file), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      const applied = await testClient.query('SELECT checksum FROM schema_migrations WHERE version = $1', [file]);
      if (applied.rowCount) {
        if (applied.rows[0].checksum !== checksum) {
          throw new Error(`Migration ${file} changed after it was applied`);
        }
        continue;
      }
      await testClient.query('BEGIN');
      try {
        await testClient.query(sql);
        await testClient.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1,$2)', [file, checksum]);
        await testClient.query('COMMIT');
      } catch (error) {
        await testClient.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await testClient.end();
  }
}
