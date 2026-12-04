import { Server as SocketIOServer } from 'socket.io';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { ActivityFeedItem } from '../types.ts';

let simulatorEnabled = false;

export function isSimulatorEnabled(): boolean {
  return simulatorEnabled;
}

export function setSimulatorEnabled(enabled: boolean): boolean {
  simulatorEnabled = enabled;
  return simulatorEnabled;
}

export function setupRealtime(io: SocketIOServer): NodeJS.Timeout {
  io.on('connection', (socket) => {
    socket.emit('realtime:init', {
      badgeCounts: mockDb.getBadgeCounts(),
      activityFeed: mockDb.liveActivity.slice(0, 10),
    });
  });

  return setInterval(() => {
    if (!simulatorEnabled || mockDb.accounts.length === 0 || mockDb.agents.length === 0) {
      return;
    }

    const acc = mockDb.accounts[Math.floor(Math.random() * mockDb.accounts.length)];
    const agent = mockDb.agents[Math.floor(Math.random() * mockDb.agents.length)];
    const eventTypes: ActivityFeedItem['type'][] = ['PTP', 'CBK', 'BPTP', 'LPTP', 'PAYMENT', 'FOS'];
    const type = eventTypes[Math.floor(Math.random() * eventTypes.length)];
    const amount = Math.floor(3000 + Math.random() * 42000);
    const now = new Date().toISOString();

    const messages: Record<ActivityFeedItem['type'], string> = {
      PTP: `${agent.name} secured PTP of ₹${amount.toLocaleString('en-IN')} on ${acc.accountNumber}`,
      CBK: `${agent.name} scheduled callback for ${acc.customerName} (${acc.accountNumber})`,
      BPTP: `Broken PTP flagged on ${acc.accountNumber} (${acc.customerName})`,
      LPTP: `Late PTP alert for ${acc.accountNumber} — follow-up queued`,
      PAYMENT: `Payment ₹${amount.toLocaleString('en-IN')} cleared for ${acc.accountNumber}`,
      FOS: `${acc.fosName} checked in near ${acc.city} for ${acc.accountNumber}`,
    };

    // Write real state changes to DB
    acc.lastContactedAt = now;
    if (type === 'PTP' || type === 'CBK' || type === 'BPTP' || type === 'LPTP') {
      acc.disposition = type;
      if (type === 'PTP' || type === 'LPTP') acc.ptpAmount = amount;
    } else if (type === 'PAYMENT') {
      acc.overdueAmount = Math.max(0, acc.overdueAmount - amount);
      mockDb.payments.unshift({
        id: `pay-sim-${Date.now()}`,
        receiptNo: `RCPT-${Math.floor(70000 + Math.random() * 29999)}`,
        accountNumber: acc.accountNumber,
        customerName: acc.customerName,
        amount,
        mode: 'UPI',
        status: 'Cleared',
        collectedBy: agent.name,
        paidAt: now,
        campaign: acc.campaign,
      });
    }

    const activity: ActivityFeedItem = {
      id: `act-${Date.now()}`,
      type,
      message: messages[type],
      agentName: type === 'FOS' ? acc.fosName : agent.name,
      accountNumber: acc.accountNumber,
      amount,
      timestamp: now,
    };

    mockDb.liveActivity.unshift(activity);
    if (mockDb.liveActivity.length > 30) mockDb.liveActivity.pop();

    agent.callsHandled += 1;
    if (type === 'PTP') agent.ptpCount += 1;
    if (type === 'CBK') agent.cbkCount += 1;
    if (type === 'PAYMENT') agent.collectedAmount += amount;

    if (mockDb.fos.length > 0) {
      const fos = mockDb.fos[Math.floor(Math.random() * mockDb.fos.length)];
      fos.lat = Number((fos.lat + (Math.random() - 0.5) * 0.004).toFixed(5));
      fos.lng = Number((fos.lng + (Math.random() - 0.5) * 0.004).toFixed(5));
      fos.lastPing = now;
      io.emit('fos:location', fos);
    }

    mockDb.notifications.unshift({
      id: `ntf-${Date.now()}`,
      title: `${type} Live Event`,
      message: messages[type],
      accountNumber: acc.accountNumber,
      severity: type === 'BPTP' ? 'danger' : type === 'PAYMENT' || type === 'PTP' ? 'success' : 'info',
      read: false,
      createdAt: now,
    });
    if (mockDb.notifications.length > 20) mockDb.notifications.pop();

    saveDatabase();

    io.emit('activity:new', activity);
    io.emit('leaderboard:update', [...mockDb.agents].sort((a, b) => b.collectedAmount - a.collectedAmount).slice(0, 8));
    io.emit('badge:counts', mockDb.getBadgeCounts());
    io.emit('dashboard:sync', { timestamp: now });
  }, 4500);
}
