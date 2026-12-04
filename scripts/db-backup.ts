import fs from 'fs';
import path from 'path';
import { DB_FILE_PATH, initPersistence } from '../server/src/data/persistence.ts';

if (!fs.existsSync(DB_FILE_PATH)) {
  initPersistence();
}

const backupsDir = path.resolve(process.cwd(), 'backups');
if (!fs.existsSync(backupsDir)) {
  fs.mkdirSync(backupsDir, { recursive: true });
}

const ts = new Date().toISOString().replace(/[:.]/g, '-');
const destPath = path.join(backupsDir, `collectiq-db-${ts}.json`);
fs.copyFileSync(DB_FILE_PATH, destPath);

const stat = fs.statSync(destPath);
console.log(`Backup created: ${destPath} (${(stat.size / 1024).toFixed(1)} KB)`);
