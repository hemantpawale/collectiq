import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  apiFetch,
  getLastUserActivityAt,
  hasRecentUserActivity,
  markUserActivity,
  refreshAccessToken,
} from '@/services/api';
import { SessionMeta, useAuthStore } from '@/store/useAuthStore';
import { SafeUser } from '@/types';
import { ConnectionStatusBanner, SessionWarningModal } from './SessionWarningModal';

function getJwtExpiryMs(token: string | null): number | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    const payload = JSON.parse(json) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const authState = useAuthStore((s) => s.authState);
  const token = useAuthStore((s) => s.token);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const session = useAuthStore((s) => s.session);
  const setAuthState = useAuthStore((s) => s.setAuthState);
  const setTokens = useAuthStore((s) => s.setTokens);
  const setSessionMeta = useAuthStore((s) => s.setSessionMeta);
  const clearSession = useAuthStore((s) => s.clearSession);
  const logout = useAuthStore((s) => s.logout);

  const [warningOpen, setWarningOpen] = useState(false);
  const [extending, setExtending] = useState(false);
  const [retryingConn, setRetryingConn] = useState(false);
  const bootStartedRef = useRef(false);

  // 1. Restore & validate session on startup
  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;

    let cancelled = false;

    const bootstrap = async () => {
      const state = useAuthStore.getState();
      if (state.token) {
        try {
          const data = await apiFetch<{ user: SafeUser; session: SessionMeta }>('/auth/session', {
            skipActivityHeader: true,
          });
          if (cancelled) return;
          setTokens(useAuthStore.getState().token || state.token, {
            session: data.session,
            user: data.user,
            broadcast: false,
          });
        } catch (err) {
          if (cancelled) return;
          if (err instanceof ApiError && (err.isNetworkError || err.status >= 500)) {
            setAuthState('disconnected');
          } else if (useAuthStore.getState().authState === 'initializing') {
            clearSession({ reason: 'expired', message: undefined, broadcast: false });
          }
        }
        return;
      }

      if (state.refreshToken) {
        try {
          const refreshed = await refreshAccessToken({ extendActivity: false });
          if (cancelled) return;
          if (!refreshed && useAuthStore.getState().authState === 'initializing') {
            clearSession({ reason: 'logout', broadcast: false });
          }
        } catch {
          if (!cancelled) {
            setAuthState('unauthenticated', null);
          }
        }
        return;
      }

      setAuthState('unauthenticated', null);
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [clearSession, setAuthState, setTokens]);

  // 2. Track real user activity (debounced)
  useEffect(() => {
    if (authState !== 'authenticated' && authState !== 'disconnected') return;

    let lastRecorded = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastRecorded < 5_000) return;
      lastRecorded = now;
      markUserActivity();
    };

    window.addEventListener('mousedown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('scroll', onActivity, { passive: true });

    return () => {
      window.removeEventListener('mousedown', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('scroll', onActivity);
    };
  }, [authState]);

  // 3. Proactive token refresh + inactivity warning / expiry check
  useEffect(() => {
    if (authState !== 'authenticated') {
      if (authState !== 'refreshing' && authState !== 'disconnected') {
        setWarningOpen(false);
      }
      return;
    }

    const checkSession = async () => {
      const current = useAuthStore.getState();
      if (!current.token) return;

      // Proactive refresh when JWT expires within 2 minutes
      const expMs = getJwtExpiryMs(current.token);
      if (expMs && expMs - Date.now() <= 120_000) {
        try {
          await refreshAccessToken({ extendActivity: hasRecentUserActivity() });
        } catch {
          // Network/5xx handled inside refreshAccessToken without logging out
        }
      }

      const latestSession = useAuthStore.getState().session;
      if (!latestSession) return;

      const inactivityMs = new Date(latestSession.inactivityExpiresAt).getTime();
      const warningBeforeMs = (latestSession.warningBeforeSec || 300) * 1000;
      const now = Date.now();
      const remainingMs = inactivityMs - now;

      // If user interacted locally after last server sync, extend smoothly before showing warning
      const localIdleMs = now - getLastUserActivityAt();
      if (remainingMs <= warningBeforeMs && localIdleMs < 60_000) {
        try {
          await refreshAccessToken({ extendActivity: true });
          setWarningOpen(false);
          return;
        } catch {
          // fall through
        }
      }

      if (remainingMs <= 0) {
        setWarningOpen(false);
        await logout({
          reason: 'expired',
          message: 'Your session expired due to inactivity. Please sign in again.',
        });
        return;
      }

      if (remainingMs <= warningBeforeMs) {
        setWarningOpen(true);
      } else {
        setWarningOpen(false);
      }
    };

    const interval = window.setInterval(() => {
      void checkSession();
    }, 15_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkSession();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    void checkSession();

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authState, logout, setSessionMeta, token, refreshToken]);

  const handleContinueSession = useCallback(async () => {
    setExtending(true);
    try {
      markUserActivity();
      const refreshed = await refreshAccessToken({ extendActivity: true });
      if (refreshed) {
        setWarningOpen(false);
      }
    } finally {
      setExtending(false);
    }
  }, []);

  const handleWarningLogout = useCallback(async () => {
    setWarningOpen(false);
    await logout({ reason: 'logout' });
  }, [logout]);

  const handleRetryConnection = useCallback(async () => {
    setRetryingConn(true);
    try {
      const data = await apiFetch<{ user: SafeUser; session: SessionMeta }>('/auth/session', {
        skipActivityHeader: true,
      });
      setTokens(useAuthStore.getState().token || '', {
        session: data.session,
        user: data.user,
        broadcast: false,
      });
    } catch {
      // keep disconnected banner visible
    } finally {
      setRetryingConn(false);
    }
  }, [setTokens]);

  return (
    <>
      {children}
      <SessionWarningModal
        open={warningOpen}
        inactivityExpiresAt={session?.inactivityExpiresAt || null}
        busy={extending}
        onContinue={() => void handleContinueSession()}
        onLogout={() => void handleWarningLogout()}
      />
      <ConnectionStatusBanner
        disconnected={authState === 'disconnected'}
        onRetry={() => void handleRetryConnection()}
        retrying={retryingConn}
      />
    </>
  );
}
