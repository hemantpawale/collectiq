import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppearanceMode, THEME_PRESETS } from '@/styles/themes';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error' | 'warning';
}

export function resolveIsDark(appearance: AppearanceMode): boolean {
  if (appearance === 'dark') return true;
  if (appearance === 'light') return false;
  return typeof window !== 'undefined'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
}

export function applyAppearanceToDom(appearance: AppearanceMode): void {
  if (typeof document === 'undefined') return;
  const isDark = resolveIsDark(appearance);
  document.documentElement.classList.toggle('dark', isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const palette = isDark ? THEME_PRESETS['solvance-light-charcoal'].dark : THEME_PRESETS['solvance-light-charcoal'].light;
    meta.setAttribute('content', palette.metaThemeColor);
  }
}

interface UIState {
  appearance: AppearanceMode;
  sidebarCollapsed: boolean;
  mobileDrawerOpen: boolean;
  commandPaletteOpen: boolean;
  toasts: ToastMessage[];
  setAppearance: (mode: AppearanceMode) => void;
  cycleAppearance: () => AppearanceMode;
  setSidebarCollapsed: (v: boolean) => void;
  toggleSidebar: () => void;
  setMobileDrawerOpen: (v: boolean) => void;
  setCommandPaletteOpen: (v: boolean) => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      appearance: 'light',
      sidebarCollapsed: false,
      mobileDrawerOpen: false,
      commandPaletteOpen: false,
      toasts: [],
      setAppearance: (appearance) => {
        applyAppearanceToDom(appearance);
        set({ appearance });
      },
      cycleAppearance: () => {
        const order: AppearanceMode[] = ['light', 'dark', 'system'];
        const cur = get().appearance;
        const next = order[(order.indexOf(cur) + 1) % order.length];
        applyAppearanceToDom(next);
        set({ appearance: next });
        return next;
      },
      setSidebarCollapsed: (v) => set({ sidebarCollapsed: v }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setMobileDrawerOpen: (v) => set({ mobileDrawerOpen: v }),
      setCommandPaletteOpen: (v) => set({ commandPaletteOpen: v }),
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
      version: 2,
      migrate: (persistedState: unknown, version: number) => {
        const state = (persistedState as Record<string, unknown>) || {};
        if (version < 2 && (!state.appearance || state.appearance === 'system')) {
          return { ...state, appearance: 'light' };
        }
        return state;
      },
      partialize: (state) => ({ appearance: state.appearance, sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
);
