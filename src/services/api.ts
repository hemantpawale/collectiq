import { useAuthStore } from '@/store/useAuthStore';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export class ApiError extends Error {
  status: number;
  code?: string;
  canOverride?: boolean;
  constructor(message: string, status: number, extra?: { code?: string; canOverride?: boolean }) {
    super(message);
    this.status = status;
    this.code = extra?.code;
    this.canOverride = extra?.canOverride;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    useAuthStore.getState().logout();
    throw new ApiError('Session expired. Please log in again.', 401);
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
