import { Server as SocketIOServer } from 'socket.io';

export function isSimulatorEnabled(): boolean {
  return false;
}

export function setSimulatorEnabled(_enabled: boolean): boolean {
  return false;
}

export function setupRealtime(io: SocketIOServer): NodeJS.Timeout {
  io.on('connection', (socket) => {
    socket.emit('realtime:init', {
      badgeCounts: { calls: 0, devices: 0, screenShare: 0, notifications: 0 },
      activityFeed: [],
    });
  });

  // Background mock simulator permanently disabled for strict multi-tenant isolation
  return setInterval(() => {}, 60000);
}
