import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { DB_FILE_PATH, PersistedDatabase } from '../server/src/data/persistence.ts';

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('ERROR: DATABASE_URL environment variable is required.');
    process.exit(1);
  }
  if (!fs.existsSync(DB_FILE_PATH)) {
    console.log(`No local JSON file found at ${DB_FILE_PATH}; nothing to migrate.`);
    process.exit(0);
  }

  // 1. Always create a timestamped backup before migrating
  const backupDir = path.resolve(process.cwd(), 'backups');
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `pre-pg-migrate-${Date.now()}.json`);
  fs.copyFileSync(DB_FILE_PATH, backupPath);
  console.log(`[Backup] Saved JSON backup to ${backupPath}`);

  const source = JSON.parse(fs.readFileSync(DB_FILE_PATH, 'utf8')) as PersistedDatabase;
  const needsSsl =
    process.env.NODE_ENV === 'production' ||
    databaseUrl.includes('render.com') ||
    databaseUrl.includes('sslmode=require');

  const pool = new Pool({
    connectionString: databaseUrl,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS solvance_kv_state (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existing = await pool.query<{ payload: PersistedDatabase }>(
      `SELECT payload FROM solvance_kv_state WHERE id = 'primary' LIMIT 1`,
    );

    if (existing.rows.length === 0) {
      await pool.query(
        `INSERT INTO solvance_kv_state (id, payload, updated_at)
         VALUES ('primary', $1::jsonb, NOW())`,
        [JSON.stringify(source)],
      );
      console.log('[Migrate] Inserted initial primary snapshot into PostgreSQL.');
    } else {
      // Idempotent merge: insert only missing IDs, never overwrite existing PostgreSQL rows
      const dest = existing.rows[0].payload;
      const mergeById = <T extends { id: string }>(target: T[] = [], incoming: T[] = []): T[] => {
        const seen = new Set(target.map((r) => r.id));
        const added = incoming.filter((r) => r.id && !seen.has(r.id));
        return [...target, ...added];
      };
      dest.preserved.agencies = mergeById(dest.preserved.agencies, source.preserved.agencies);
      dest.preserved.users = mergeById(dest.preserved.users, source.preserved.users);
      dest.business.accounts = mergeById(dest.business.accounts, source.business.accounts);
      dest.business.portfolios = mergeById(dest.business.portfolios, source.business.portfolios);
      await pool.query(
        `UPDATE solvance_kv_state SET payload = $1::jsonb, updated_at = NOW() WHERE id = 'primary'`,
        [JSON.stringify(dest)],
      );
      console.log('[Migrate] Idempotently merged missing records into existing PostgreSQL snapshot.');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[Migrate] Failed:', err);
  process.exit(1);
});
