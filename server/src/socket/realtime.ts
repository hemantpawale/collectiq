import { Server as SocketIOServer } from 'socket.io';
import { mockDb } from '../data/mockDb.ts';
import { ActivityFeedItem } from '../types.ts';

export function setupRealtime(io: SocketIOServer): NodeJS.Timeout {
  io.on('connection', (socket) => {
    socket.emit('realtime:init', {
      badgeCounts: mockDb.getBadgeCounts(),
      activityFeed: mockDb.liveActivity.slice(0, 10),
    });
  });

  return setInterval(() => {
    const acc = mockDb.accounts[Math.floor(Math.random() * mockDb.accounts.length)];
    const agent = mockDb.agents[Math.floor(Math.random() * mockDb.agents.length)];
    const eventTypes: ActivityFeedItem['type'][] = ['PTP', 'CBK', 'BPTP', 'LPTP', 'PAYMENT', 'FOS'];
    const type = eventTypes[Math.floor(Math.random() * eventTypes.length)];
    const amount = Math.floor(3000 + Math.random() * 42000);

    const messages: Record<ActivityFeedItem['type'], string> = {
      PTP: `${agent.name} secured PTP of ₹${amount.toLocaleString('en-IN')} on ${acc.accountNumber}`,
      CBK: `${agent.name} scheduled callback for ${acc.customerName} (${acc.accountNumber})`,
      BPTP: `Broken PTP flagged on ${acc.accountNumber} (${acc.customerName})`,
      LPTP: `Late PTP alert for ${acc.accountNumber} — follow-up queued`,
      PAYMENT: `Payment ₹${amount.toLocaleString('en-IN')} cleared for ${acc.accountNumber}`,
      FOS: `${acc.fosName} checked in near ${acc.city} for ${acc.accountNumber}`,
    };

    const now = new Date().toISOString();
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

    // Update agent stats
    agent.callsHandled += 1;
    if (type === 'PTP') agent.ptpCount += 1;
    if (type === 'CBK') agent.cbkCount += 1;
    if (type === 'PAYMENT') agent.collectedAmount += amount;

    // Subtle FOS GPS drift
    const fos = mockDb.fos[Math.floor(Math.random() * mockDb.fos.length)];
    fos.lat = Number((fos.lat + (Math.random() - 0.5) * 0.004).toFixed(5));
    fos.lng = Number((fos.lng + (Math.random() - 0.5) * 0.004).toFixed(5));
    fos.lastPing = now;

    // Occasionally add a live notification (keeps unread count realistic)
    if (Math.random() > 0.72 && mockDb.notifications.length < 15) {
      mockDb.notifications.unshift({
        id: `ntf-${Date.now()}`,
        title: `${type} Live Update`,
        message: messages[type],
        accountNumber: acc.accountNumber,
        severity: type === 'BPTP' ? 'danger' : type === 'PAYMENT' || type === 'PTP' ? 'success' : 'info',
        read: false,
        createdAt: now,
      });
    }

    io.emit('activity:new', activity);
    io.emit('leaderboard:update', [...mockDb.agents].sort((a, b) => b.collectedAmount - a.collectedAmount).slice(0, 8));
    io.emit('fos:location', fos);
    io.emit('badge:counts', mockDb.getBadgeCounts());
  }, 4000);
}
