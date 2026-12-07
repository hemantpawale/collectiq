import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { stopSipRegistration } from '@/services/sipClient';
import { disconnectSocket } from '@/services/socket';
import { AgentStatus, MyPlanSummary, SafeUser } from '@/types';

export type AuthLifecycleState =
  | 'initializing'
  | 'authenticating'
  | 'authenticated'
  | 'refreshing'
  | 'unauthenticated'
  | 'session_expired'
  | 'disconnected';

export interface SessionMeta {
  id: string;
  expiresAt: string;
  inactivityExpiresAt: string;
  lastActivityAt: string;
  rememberMe: boolean;
  warningBeforeSec: number;
  accessTokenTtlSec: number;
}

const REFRESH_STORAGE_KEY = 'solvance-rt';
const AUTH_CHANNEL_NAME = 'solvance-auth';

function readStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return (
      window.sessionStorage.getItem(REFRESH_STORAGE_KEY) ||
      window.localStorage.getItem(REFRESH_STORAGE_KEY) ||
      null
    );
  } catch {
    return null;
  }
}

function writeStoredRefreshToken(token: string | null, rememberMe: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(REFRESH_STORAGE_KEY);
    window.localStorage.removeItem(REFRESH_STORAGE_KEY);
    if (!token) return;
    if (rememberMe) {
      window.localStorage.setItem(REFRESH_STORAGE_KEY, token);
    } else {
      window.sessionStorage.setItem(REFRESH_STORAGE_KEY, token);
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

type AuthBroadcastMessage =
  | {
      type: 'TOKEN_REFRESHED';
      token: string;
      refreshToken?: string | null;
      session?: SessionMeta | null;
      user?: SafeUser | null;
      rememberMe?: boolean;
    }
  | {
      type: 'LOGOUT';
      reason?: 'logout' | 'expired';
      message?: string;
    };

let authChannel: BroadcastChannel | null = null;
function getAuthChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!authChannel) {
    authChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
  }
  return authChannel;
}

function postAuthBroadcast(msg: AuthBroadcastMessage): void {
  try {
    getAuthChannel()?.postMessage(msg);
  } catch {
    // ignore
  }
}

interface SetAuthOptions {
  refreshToken?: string | null;
  session?: SessionMeta | null;
  rememberMe?: boolean;
  broadcast?: boolean;
}

interface LogoutOptions {
  reason?: 'logout' | 'expired';
  message?: string;
  skipServer?: boolean;
  broadcast?: boolean;
}

interface AuthState {
  authState: AuthLifecycleState;
  token: string | null;
  refreshToken: string | null;
  rememberMe: boolean;
  user: SafeUser | null;
  session: SessionMeta | null;
  sessionMessage: string | null;
  myPlan: MyPlanSummary | null;
  tourOpen: boolean;
  setAuthState: (authState: AuthLifecycleState, message?: string | null) => void;
  setAuth: (token: string, user: SafeUser, opts?: SetAuthOptions) => void;
  setTokens: (
    token: string,
    opts?: { refreshToken?: string | null; session?: SessionMeta | null; user?: SafeUser | null; broadcast?: boolean },
  ) => void;
  setSessionMeta: (session: SessionMeta | null) => void;
  setUser: (user: SafeUser) => void;
  setMyPlan: (plan: MyPlanSummary | null) => void;
  setTourOpen: (open: boolean) => void;
  updateStatus: (status: AgentStatus) => void;
  clearSession: (opts?: { reason?: 'logout' | 'expired'; message?: string; broadcast?: boolean }) => void;
  logout: (opts?: LogoutOptions) => Promise<void>;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      authState: 'initializing',
      token: null,
      refreshToken: readStoredRefreshToken(),
      rememberMe: false,
      user: null,
      session: null,
      sessionMessage: null,
      myPlan: null,
      tourOpen: false,

      setAuthState: (authState, message) =>
        set((state) => ({
          authState,
          sessionMessage: message !== undefined ? message : state.sessionMessage,
        })),

      setAuth: (token, user, opts) => {
        const rememberMe = opts?.rememberMe ?? get().rememberMe;
        const refreshToken = opts?.refreshToken !== undefined ? opts.refreshToken : get().refreshToken;
        const session = opts?.session !== undefined ? opts.session : get().session;
        if (refreshToken !== undefined) {
          writeStoredRefreshToken(refreshToken, rememberMe);
        }
        set({
          authState: 'authenticated',
          token,
          refreshToken: refreshToken ?? null,
          rememberMe,
          user,
          session: session ?? null,
          sessionMessage: null,
          tourOpen: user.role !== 'Super Admin' && user.hasCompletedOnboarding === false,
        });
        if (opts?.broadcast !== false) {
          postAuthBroadcast({
            type: 'TOKEN_REFRESHED',
            token,
            refreshToken: refreshToken ?? null,
            session: session ?? null,
            user,
            rememberMe,
          });
        }
      },

      setTokens: (token, opts) => {
        const state = get();
        const rememberMe = opts?.session?.rememberMe ?? state.rememberMe;
        const refreshToken = opts?.refreshToken !== undefined ? opts.refreshToken : state.refreshToken;
        const session = opts?.session !== undefined ? opts.session : state.session;
        const user = opts?.user !== undefined ? opts.user : state.user;
        if (refreshToken !== undefined) {
          writeStoredRefreshToken(refreshToken, rememberMe);
        }
        set({
          authState: 'authenticated',
          token,
          refreshToken: refreshToken ?? null,
          rememberMe,
          session: session ?? null,
          user,
          sessionMessage: null,
        });
        if (opts?.broadcast !== false) {
          postAuthBroadcast({
            type: 'TOKEN_REFRESHED',
            token,
            refreshToken: refreshToken ?? null,
            session: session ?? null,
            user,
            rememberMe,
          });
        }
      },

      setSessionMeta: (session) => set({ session }),
      setUser: (user) => set({ user }),
      setMyPlan: (myPlan) => set({ myPlan }),
      setTourOpen: (tourOpen) => set({ tourOpen }),
      updateStatus: (status) =>
        set((state) => ({
          user: state.user ? { ...state.user, status } : null,
        })),

      clearSession: (opts) => {
        stopSipRegistration();
        disconnectSocket();
        writeStoredRefreshToken(null, false);
        const reason = opts?.reason ?? 'logout';
        set({
          authState: reason === 'expired' ? 'session_expired' : 'unauthenticated',
          token: null,
          refreshToken: null,
          rememberMe: false,
          user: null,
          session: null,
          sessionMessage: opts?.message ?? null,
          myPlan: null,
          tourOpen: false,
        });
        if (opts?.broadcast !== false) {
          postAuthBroadcast({
            type: 'LOGOUT',
            reason,
            message: opts?.message,
          });
        }
      },

      logout: async (opts) => {
        const { token, refreshToken } = get();
        get().clearSession({
          reason: opts?.reason ?? 'logout',
          message: opts?.message,
          broadcast: opts?.broadcast,
        });

        if (!opts?.skipServer) {
          try {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = `Bearer ${token}`;
            await fetch(`${API_BASE}/auth/logout`, {
              method: 'POST',
              credentials: 'include',
              headers,
              body: JSON.stringify({ refreshToken }),
            });
          } catch {
            // Best-effort server revocation; local session is already cleared.
          }
        }
      },
    }),
    {
      name: 'solvance-auth',
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        rememberMe: state.rememberMe,
        session: state.session,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const storedRt = readStoredRefreshToken();
        if (storedRt && !state.refreshToken) {
          state.refreshToken = storedRt;
        }
        // AuthProvider validates persisted token/refresh cookie on startup.
        state.authState = 'initializing';
      },
    },
  ),
);

if (typeof window !== 'undefined') {
  const channel = getAuthChannel();
  if (channel) {
    channel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'TOKEN_REFRESHED') {
        useAuthStore.getState().setTokens(msg.token, {
          refreshToken: msg.refreshToken,
          session: msg.session,
          user: msg.user,
          broadcast: false,
        });
      } else if (msg.type === 'LOGOUT') {
        useAuthStore.getState().clearSession({
          reason: msg.reason ?? 'logout',
          message: msg.message,
          broadcast: false,
        });
      }
    };
  }
}
