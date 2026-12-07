import { SessionMeta, useAuthStore } from '@/store/useAuthStore';
import { SafeUser } from '@/types';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export class ApiError extends Error {
  status: number;
  code?: string;
  canOverride?: boolean;
  isNetworkError?: boolean;

  constructor(
    message: string,
    status: number,
    opts?: { code?: string; canOverride?: boolean; isNetworkError?: boolean },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = opts?.code;
    this.canOverride = opts?.canOverride;
    this.isNetworkError = opts?.isNetworkError;
  }
}

let lastUserInteractionAt = typeof Date !== 'undefined' ? Date.now() : 0;

export function markUserActivity(): void {
  lastUserInteractionAt = Date.now();
}

export function getLastUserActivityAt(): number {
  return lastUserInteractionAt;
}

export function hasRecentUserActivity(windowMs = 60_000): boolean {
  return Date.now() - lastUserInteractionAt <= windowMs;
}

const AUTH_NO_REFRESH_PATHS = [
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/logout-all',
  '/auth/forgot-password',
  '/auth/reset-password',
];

const NON_IDEMPOTENT_POST_PREFIXES = [
  '/upload-jobs',
  '/payment',
  '/telephony/calls',
  '/telephony/dial',
];

function isNonIdempotentPost(path: string, method: string): boolean {
  if (method.toUpperCase() !== 'POST') return false;
  return NON_IDEMPOTENT_POST_PREFIXES.some((prefix) => path.includes(prefix));
}

interface RefreshResponse {
  token: string;
  accessToken: string;
  refreshToken: string;
  expiresInSec: number;
  session: SessionMeta;
  user: SafeUser;
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(opts?: { extendActivity?: boolean }): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  const extendActivity = opts?.extendActivity ?? hasRecentUserActivity();

  refreshPromise = (async () => {
    const store = useAuthStore.getState();
    const prevAuthState = store.authState;
    if (prevAuthState === 'authenticated') {
      store.setAuthState('refreshing');
    }

    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refreshToken: store.refreshToken || undefined,
          extendActivity,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as Partial<RefreshResponse> & {
        error?: string;
        code?: string;
      };

      if (res.ok && data.token) {
        useAuthStore.getState().setTokens(data.token, {
          refreshToken: data.refreshToken ?? null,
          session: data.session ?? null,
          user: data.user ?? null,
        });
        return data.token;
      }

      if (res.status === 401 || res.status === 403) {
        useAuthStore.getState().clearSession({
          reason: 'expired',
          message: data.error || 'Your session has expired. Please sign in again.',
        });
        return null;
      }

      // 5xx or 429: keep user logged in, restore prior state or mark disconnected
      useAuthStore.getState().setAuthState(
        res.status >= 500 ? 'disconnected' : prevAuthState === 'refreshing' ? 'authenticated' : prevAuthState,
      );
      throw new ApiError(data.error || `Session refresh failed (${res.status})`, res.status, {
        code: data.code,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      // Network error / server sleeping: preserve session, never auto-logout
      useAuthStore.getState().setAuthState('disconnected');
      throw new ApiError(
        'Unable to reach server. Please check your connection.',
        0,
        { isNetworkError: true, code: 'NETWORK_ERROR' },
      );
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

interface InternalRequestOptions extends RequestInit {
  _retriedAfterRefresh?: boolean;
  skipActivityHeader?: boolean;
}

export async function apiFetch<T>(path: string, options: InternalRequestOptions = {}): Promise<T> {
  const { _retriedAfterRefresh, skipActivityHeader, ...fetchOptions } = options;
  const token = useAuthStore.getState().token;
  const headers = new Headers(fetchOptions.headers || {});

  if (!(fetchOptions.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!skipActivityHeader && hasRecentUserActivity()) {
    headers.set('X-User-Activity', '1');
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...fetchOptions,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new ApiError(
      'Unable to reach server. Please check your connection.',
      0,
      { isNetworkError: true, code: 'NETWORK_ERROR' },
    );
  }

  if (useAuthStore.getState().authState === 'disconnected' && res.status < 500) {
    useAuthStore.getState().setAuthState('authenticated');
  }

  const isAuthEndpoint = AUTH_NO_REFRESH_PATHS.some((p) => path.startsWith(p));

  if (res.status === 401 && !isAuthEndpoint && !_retriedAfterRefresh) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    const code = errBody.code;

    if (code === 'SESSION_REVOKED' || code === 'SESSION_EXPIRED' || code === 'ACCOUNT_INACTIVE') {
      useAuthStore.getState().clearSession({
        reason: 'expired',
        message: errBody.error || 'Your session has expired. Please sign in again.',
      });
      throw new ApiError(
        errBody.error || 'Your session has expired. Please sign in again.',
        401,
        { code },
      );
    }

    const newToken = await refreshAccessToken({ extendActivity: hasRecentUserActivity() });
    if (!newToken) {
      throw new ApiError('Your session has expired. Please sign in again.', 401, {
        code: 'SESSION_EXPIRED',
      });
    }

    const method = fetchOptions.method || 'GET';
    if (isNonIdempotentPost(path, method)) {
      throw new ApiError('Your session was refreshed. Please submit again.', 401, {
        code: 'SESSION_REFRESHED_RETRY_MANUAL',
      });
    }

    return apiFetch<T>(path, {
      ...fetchOptions,
      skipActivityHeader,
      _retriedAfterRefresh: true,
    });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, {
      code: typeof data.code === 'string' ? data.code : undefined,
      canOverride: typeof data.canOverride === 'boolean' ? data.canOverride : undefined,
    });
  }

  return data as T;
}
