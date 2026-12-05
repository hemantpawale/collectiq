import { create } from 'zustand';
import { ActivityFeedItem, AgentPerformance, BadgeCounts } from '@/types';

interface RealtimeState {
  connected: boolean;
  badgeCounts: BadgeCounts;
  activityFeed: ActivityFeedItem[];
  leaderboard: AgentPerformance[];
  setConnected: (v: boolean) => void;
  setBadgeCounts: (counts: BadgeCounts) => void;
  setActivityFeed: (items: ActivityFeedItem[]) => void;
  prependActivity: (item: ActivityFeedItem) => void;
  setLeaderboard: (items: AgentPerformance[]) => void;
}

export const useRealtimeStore = create<RealtimeState>((set) => ({
  connected: false,
  badgeCounts: { calls: 0, devices: 0, screenShare: 0, notifications: 0 },
  activityFeed: [],
  leaderboard: [],
  setConnected: (connected) => set({ connected }),
  setBadgeCounts: (badgeCounts) => set({ badgeCounts }),
  setActivityFeed: (activityFeed) => set({ activityFeed }),
  prependActivity: (item) =>
    set((s) => ({ activityFeed: [item, ...s.activityFeed].slice(0, 15) })),
  setLeaderboard: (leaderboard) => set({ leaderboard }),
}));
