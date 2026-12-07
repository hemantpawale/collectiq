import 'dotenv/config';
import dotenv from 'dotenv';
import path from 'path';
import {
  applySnapshotToMemory,
  initPersistence,
  saveDatabase,
  snapshotDatabase,
} from '../server/src/data/persistence.ts';
import { generateDefaultUsers, generateFreshBusinessData } from '../server/src/data/seedGenerator.ts';

dotenv.config({ path: path.resolve(process.cwd(), 'server/.env') });

if (process.env.NODE_ENV === 'production') {
  console.error('REFUSED: db:seed:fresh cannot run when NODE_ENV=production.');
  process.exit(1);
}
if (process.env.SEED_ON_EMPTY !== 'true') {
  console.error('REFUSED: Set SEED_ON_EMPTY=true to seed an empty database.');
  process.exit(1);
}

const args = process.argv.slice(2);
const isSmall = args.includes('--small');
const seedArg = args.find((a) => a.startsWith('--seed='));
const seed = seedArg ? Number(seedArg.split('=')[1]) : 20261204;
const count = isSmall ? 30 : 300;

initPersistence();
const snap = snapshotDatabase();
const fresh = generateFreshBusinessData({ count, seed });

// Ensure default demo users exist while preserving any custom users/appearance
const defaults = generateDefaultUsers();
for (const def of defaults) {
  if (!snap.preserved.users.some((u) => u.email.toLowerCase() === def.email.toLowerCase())) {
    snap.preserved.users.push(def);
  }
}

snap.business.agents = fresh.agents;
snap.business.fos = fresh.fos;
snap.business.accounts = fresh.accounts;
snap.business.notes = fresh.notes;
snap.business.callLogs = fresh.callLogs;
snap.business.ptpHistory = fresh.ptpHistory;
snap.business.allocations = fresh.allocations;
snap.business.documents = fresh.documents;
snap.business.tasks = fresh.tasks;
snap.business.payments = fresh.payments;
snap.business.history = fresh.history;
snap.business.modules = fresh.modules;
snap.business.notifications = fresh.notifications;
snap.business.liveActivity = fresh.liveActivity;
snap.business.calls = fresh.calls;
snap.updatedAt = new Date().toISOString();

applySnapshotToMemory(snap);
saveDatabase(snap);

const todayStr = new Date().toISOString().slice(0, 10);
const todayAccounts = fresh.accounts.filter((a) => a.lastContactedAt.slice(0, 10) === todayStr);
const countDisp = (d: string) => todayAccounts.filter((a) => a.disposition === d).length;

console.log('\n=== Solvance Fresh Seed Summary ===');
console.log(`Mode: ${isSmall ? '--small (30)' : 'full (300)'} | Seed: ${seed}`);
console.log(`Accounts: ${fresh.accounts.length} (including 2 TEST accounts)`);
console.log(`Agents: ${fresh.agents.length} | FOS: ${fresh.fos.length} | Users: ${snap.preserved.users.length}`);
console.log(`Call Logs: ${fresh.callLogs.length} | Telephony Calls: ${fresh.calls.length}`);
console.log(`PTPs/CBKs: ${fresh.ptpHistory.length} | Payments: ${fresh.payments.length} | Tasks: ${fresh.tasks.length}`);
console.log(`Notes: ${fresh.notes.length} | History: ${fresh.history.length} | Notifications: ${fresh.notifications.length}`);
console.log(
  `Today KPI Totals -> PTP: ${countDisp('PTP')} | CBK: ${countDisp('CBK')} | BPTP: ${countDisp('BPTP')} | LPTP: ${countDisp('LPTP')}`,
);
console.log('\nTEST Accounts (safe for real Vobiz calls):');
fresh.testAccounts.forEach((t) => {
  console.log(`  - ${t.accountNumber} | ${t.customerName} | Phone: ${t.phone}`);
});
console.log('\nDemo Logins (Password: Demo@12345):');
snap.preserved.users.forEach((u) => {
  console.log(`  - ${u.role.padEnd(7)} | ${u.email} (${u.name})`);
});
