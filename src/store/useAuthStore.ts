import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AgentStatus, SafeUser } from '@/types';

interface AuthState {
  token: string | null;
  user: SafeUser | null;
  setAuth: (token: string, user: SafeUser) => void;
  updateStatus: (status: AgentStatus) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      updateStatus: (status) =>
        set((state) => ({
          user: state.user ? { ...state.user, status } : null,
        })),
      logout: () => set({ token: null, user: null }),
    }),
    { name: 'collectiq-auth' },
  ),
);
