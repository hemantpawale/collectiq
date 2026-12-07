import { mockDb } from '../data/mockDb.ts';
import { scheduleSaveDatabase } from '../data/persistence.ts';
import {
  computePortfolioExpiryState,
  expireStaleGrantsAndRequests,
  getIstDateStr,
  getIstNow,
} from './allocationPolicy.ts';

let lastSyncIstDay = '';
let lastReminderIstDay = '';

export function runDailyExpirySync(refNow: Date = new Date()): {
  expiredPortfoliosCount: number;
  dateIst: string;
} {
  const todayIST = getIstDateStr(refNow);
  let expiredCount = 0;

  for (const pf of mockDb.portfolios) {
    if (pf.deletedAt) continue;
    const state = computePortfolioExpiryState(pf, refNow);
    if (state.isExpired && pf.status !== 'EXPIRED') {
      pf.status = 'EXPIRED';
      pf.updatedAt = refNow.toISOString();
      expiredCount += 1;
    }
  }

  expireStaleGrantsAndRequests();
  if (expiredCount > 0) {
    scheduleSaveDatabase(150);
  }
  return { expiredPortfoliosCount: expiredCount, dateIst: todayIST };
}

export function runExpiryReminders(refNow: Date = new Date()): {
  notificationsSent: number;
  dateIst: string;
} {
  const todayIST = getIstDateStr(refNow);
  let sent = 0;

  for (const pf of mockDb.portfolios) {
    if (pf.deletedAt) continue;
    const state = computePortfolioExpiryState(pf, refNow);
    if (state.daysLeft === null) continue;
    if (![7, 3, 1, 0].includes(state.daysLeft)) continue;

    const dedupKey = `exp-rem-${pf.id}-${state.daysLeft}-${todayIST}`;
    if (mockDb.notifications.some((n) => n.id === dedupKey)) continue;

    const msg =
      state.daysLeft === 0
        ? `Portfolio "${pf.name}" expires today. Employees will lose access after 23:59 IST.`
        : `Portfolio "${pf.name}" expires in ${state.daysLeft} day${state.daysLeft === 1 ? '' : 's'}. Employees will lose access.`;

    mockDb.notifications.unshift({
      id: dedupKey,
      agencyId: pf.agencyId || null,
      title: state.daysLeft === 0 ? 'Portfolio Expires Today' : 'Portfolio Expiry Reminder',
      message: msg,
      severity: state.daysLeft <= 1 ? 'danger' : 'warning',
      read: false,
      createdAt: refNow.toISOString(),
    });
    sent += 1;
  }

  if (sent > 0) {
    scheduleSaveDatabase(150);
  }
  return { notificationsSent: sent, dateIst: todayIST };
}

export function startExpirySchedulers(): NodeJS.Timeout {
  // Initial non-destructive sync
  runDailyExpirySync();

  return setInterval(() => {
    const ist = getIstNow();
    const todayIST = ist.toISOString().slice(0, 10);
    const hhmm = ist.getUTCHours() * 60 + ist.getUTCMinutes();

    if (hhmm >= 5 && lastSyncIstDay !== todayIST) {
      lastSyncIstDay = todayIST;
      const res = runDailyExpirySync();
      console.log('[ExpiryJob] Daily sync:', res);
    }

    if (hhmm >= 9 * 60 && lastReminderIstDay !== todayIST) {
      lastReminderIstDay = todayIST;
      const res = runExpiryReminders();
      console.log('[ReminderJob] Daily reminders:', res);
    }
  }, 5 * 60 * 1000);
}
