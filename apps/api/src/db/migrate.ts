import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db, pool } from './index';
import { logger } from '../lib/logger';

const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? path.resolve(process.cwd(), 'db/migrations');

async function ensureMigrationsTable(): Promise<void> {
  await db.schema
    .createTable('schema_migrations')
    .ifNotExists()
    .addColumn('version', 'text', (col) => col.primaryKey())
    .addColumn('checksum', 'text', (col) => col.notNull())
    .addColumn('applied_at', 'timestamptz', (col) => col.notNull().defaultTo('now()'))
    .execute();
}

export async function runMigrations(): Promise<string[]> {
  await ensureMigrationsTable();
  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const applied = await db.selectFrom('schema_migrations' as any).selectAll().execute();
  const appliedMap = new Map((applied as any[]).map((row) => [row.version, row.checksum]));
  const executed: string[] = [];

  for (const file of files) {
    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const previous = appliedMap.get(file);

    if (previous) {
      if (previous !== checksum) {
        throw new Error(
          `Migration ${file} changed after it was applied. Create a new migration instead.`,
        );
      }
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
        [file, checksum],
      );
      await client.query('COMMIT');
      executed.push(file);
      logger.info({ migration: file }, 'migration applied');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  return executed;
}

if (require.main === module) {
  runMigrations()
    .then(async (executed) => {
      logger.info({ executed }, 'migrations complete');
      await db.destroy();
    })
    .catch(async (error) => {
      logger.error({ err: error }, 'migration failed');
      await db.destroy();
      process.exitCode = 1;
    });
}
