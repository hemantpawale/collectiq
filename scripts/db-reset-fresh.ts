import readline from 'readline';
import {
  applySnapshotToMemory,
  DB_FILE_PATH,
  initPersistence,
  saveDatabase,
  snapshotDatabase,
} from '../server/src/data/persistence.ts';

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DESTRUCTIVE_RESET !== 'true') {
  console.error(
    'REFUSED: db:reset:fresh cannot run when NODE_ENV=production unless ALLOW_DESTRUCTIVE_RESET=true.',
  );
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

rl.question(
  'WARNING: This will delete all business data (accounts, calls, payments, PTPs, tasks, history).\n' +
    'Users, roles, Vobiz settings, encrypted endpoints, webhook secrets, and theme settings will be KEPT.\n' +
    'Type RESET to confirm: ',
  (answer) => {
    rl.close();
    if (answer.trim() !== 'RESET') {
      console.log('Aborted. No data was deleted.');
      process.exit(1);
    }

    initPersistence();
    const snap = snapshotDatabase();

    // Delete ONLY business data; keep snap.preserved (users, roles, Vobiz settings, endpoints, themes)
    snap.business = {
      agents: [],
      fos: [],
      accounts: [],
      notes: [],
      callLogs: [],
      ptpHistory: [],
      allocations: [],
      documents: [],
      tasks: [],
      payments: [],
      history: [],
      modules: {
        'smart-rewards': [],
        'smart-rmi': [],
        assessment: [],
        milestone: [],
        'smart-obd': [],
        'portfolio-settings': [],
        'auto-allocation': [],
      },
      notifications: [],
      liveActivity: [],
      calls: [],
      campaigns: [],
    };
    snap.updatedAt = new Date().toISOString();

    applySnapshotToMemory(snap);
    saveDatabase(snap);
    console.log(`Business data reset in ${DB_FILE_PATH}.`);
    console.log(
      `Preserved: ${snap.preserved.users.length} users, ${snap.preserved.telephonyConfig.endpoints.length} Vobiz endpoints, ${snap.preserved.telephonyConfig.numbers.length} numbers, compliance & theme settings.`,
    );
  },
);
