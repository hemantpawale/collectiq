import { useEffect } from 'react';
import { getSocket } from '@/services/socket';
import { useRealtimeStore } from '@/store/useRealtimeStore';
import { useAuthStore } from '@/store/useAuthStore';
import { ActivityFeedItem, AgentPerformance, BadgeCounts } from '@/types';

export function useRealtimeConnection(): void {
  const token = useAuthStore((s) => s.token);
  const { setConnected, setBadgeCounts, setActivityFeed, prependActivity, setLeaderboard } =
    useRealtimeStore();

  useEffect(() => {
    if (!token) return;
    const socket = getSocket();

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onInit = (payload: { badgeCounts: BadgeCounts; activityFeed: ActivityFeedItem[] }) => {
      setBadgeCounts(payload.badgeCounts);
      setActivityFeed(payload.activityFeed);
    };
    const onActivity = (item: ActivityFeedItem) => prependActivity(item);
    const onLeaderboard = (items: AgentPerformance[]) => setLeaderboard(items);
    const onBadges = (counts: BadgeCounts) => setBadgeCounts(counts);

    setConnected(socket.connected);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('realtime:init', onInit);
    socket.on('activity:new', onActivity);
    socket.on('leaderboard:update', onLeaderboard);
    socket.on('badge:counts', onBadges);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('realtime:init', onInit);
      socket.off('activity:new', onActivity);
      socket.off('leaderboard:update', onLeaderboard);
      socket.off('badge:counts', onBadges);
    };
  }, [token, setConnected, setBadgeCounts, setActivityFeed, prependActivity, setLeaderboard]);
}
