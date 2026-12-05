import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AgentStatus, MyPlanSummary, SafeUser } from '@/types';

interface AuthState {
  token: string | null;
  user: SafeUser | null;
  myPlan: MyPlanSummary | null;
  tourOpen: boolean;
  setAuth: (token: string, user: SafeUser) => void;
  setUser: (user: SafeUser) => void;
  setMyPlan: (plan: MyPlanSummary | null) => void;
  setTourOpen: (open: boolean) => void;
  updateStatus: (status: AgentStatus) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      myPlan: null,
      tourOpen: false,
      setAuth: (token, user) =>
        set({
          token,
          user,
          tourOpen: user.role !== 'Super Admin' && user.hasCompletedOnboarding === false,
        }),
      setUser: (user) => set({ user }),
      setMyPlan: (myPlan) => set({ myPlan }),
      setTourOpen: (tourOpen) => set({ tourOpen }),
      updateStatus: (status) =>
        set((state) => ({
          user: state.user ? { ...state.user, status } : null,
        })),
      logout: () => set({ token: null, user: null, myPlan: null, tourOpen: false }),
    }),
    {
      name: 'solvance-auth',
      partialize: (state) => ({ token: state.token, user: state.user }),
    },
  ),
);
