import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppearanceMode, CLEAN_DAYLIGHT_THEME } from '@/styles/themes';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error' | 'warning';
}

export function applyAppearanceToDom(appearance: AppearanceMode = 'light'): void {
  if (typeof document === 'undefined') return;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark = appearance === 'dark' || (appearance === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
  try {
    localStorage.setItem('solvance-appearance', appearance);
  } catch {
    // ignore storage errors
  }
  const meta = document.querySelector('meta[name="theme-color"]:not([media])') ||
    document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0B0B0D' : CLEAN_DAYLIGHT_THEME.metaThemeColor);
  }
}

interface UIState {
  appearance: AppearanceMode;
  sidebarCollapsed: boolean;
  mobileDrawerOpen: boolean;
  commandPaletteOpen: boolean;
  accountDetailOpen: boolean;
  toasts: ToastMessage[];
  setAppearance: (mode: AppearanceMode) => void;
  setSidebarCollapsed: (v: boolean) => void;
  toggleSidebar: () => void;
  setMobileDrawerOpen: (v: boolean) => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setAccountDetailOpen: (v: boolean) => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      appearance: 'light',
      sidebarCollapsed: false,
      mobileDrawerOpen: false,
      commandPaletteOpen: false,
      accountDetailOpen: false,
      toasts: [],
      setAppearance: (mode) => {
        applyAppearanceToDom(mode);
        set({ appearance: mode });
      },
      setSidebarCollapsed: (v) => set({ sidebarCollapsed: v }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setMobileDrawerOpen: (v) => set({ mobileDrawerOpen: v }),
      setCommandPaletteOpen: (v) => set({ commandPaletteOpen: v }),
      setAccountDetailOpen: (v) => set({ accountDetailOpen: v }),
      addToast: (toast) => {
        const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
        setTimeout(() => {
          set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
        }, 4000);
      },
      removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: 'solvance-ui',
      version: 4,
      migrate: (persistedState: unknown) => {
        const state = (persistedState as Partial<UIState>) || {};
        const appearance: AppearanceMode =
          state.appearance === 'dark' || state.appearance === 'system' ? state.appearance : 'light';
        return { sidebarCollapsed: Boolean(state.sidebarCollapsed), appearance };
      },
      partialize: (state) => ({ appearance: state.appearance, sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
);
