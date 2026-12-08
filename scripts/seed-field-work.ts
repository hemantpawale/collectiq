import 'dotenv/config';
import { initPersistence, initPostgresPersistence, saveDatabase } from '../server/src/data/persistence.ts';
import { ensureFieldWorkTables } from '../server/src/services/fieldWorkStore.ts';
import { seedFieldWorkDemoData } from '../server/src/routes/fieldWork.ts';

async function main() {
  initPersistence();
  await initPostgresPersistence();
  await ensureFieldWorkTables();
  const res = seedFieldWorkDemoData();
  saveDatabase();
  console.log('[Seed][FieldWork] Done:', res);
}

main().catch((err) => {
  console.error('[Seed][FieldWork] Failed:', err);
  process.exit(1);
});
