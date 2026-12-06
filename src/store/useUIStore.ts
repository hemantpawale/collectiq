import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppearanceMode, CLEAN_DAYLIGHT_THEME } from '@/styles/themes';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error' | 'warning';
}

export function applyAppearanceToDom(_appearance?: AppearanceMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.remove('dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', CLEAN_DAYLIGHT_THEME.metaThemeColor);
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
      setAppearance: () => {
        applyAppearanceToDom('light');
        set({ appearance: 'light' });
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
      version: 3,
      migrate: (persistedState: unknown) => {
        const state = (persistedState as Partial<UIState>) || {};
        return { sidebarCollapsed: Boolean(state.sidebarCollapsed), appearance: 'light' as const };
      },
      partialize: (state) => ({ appearance: state.appearance, sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
);
