export type ThemePresetId = 'orange-navy';
export type AppearanceMode = 'light' | 'dark' | 'system';

export interface ThemePalette {
  primary: string;
  primaryHover: string;
  primaryForeground: string;
  brand: string;
  accent: string;
  primarySoft: string;
  ring: string;
  navy900: string;
  navy800: string;
  navy700: string;
  background: string;
  surface: string;
  surface2: string;
  border: string;
  borderStrong: string;
  foreground: string;
  foregroundSecondary: string;
  mutedForeground: string;
  sidebarBg: string;
  sidebarFg: string;
  sidebarHoverBg: string;
  sidebarActiveBg: string;
  sidebarActiveFg: string;
  sidebarIndicator: string;
  sidebarActiveIcon: string;
  topbarBg: string;
  topbarIcon: string;
  badgeBg: string;
  badgeFg: string;
  selectionBg: string;
  selectionFg: string;
  glassBg: string;
  glassBorder: string;
  // Fixed status colors + AA-compliant text variants for soft badges
  success: string;
  successFg: string;
  warning: string;
  warningFg: string;
  danger: string;
  dangerFg: string;
  info: string;
  infoFg: string;
  // KPI card gradients + text
  kpiPtp: string;
  kpiCbk: string;
  kpiBptp: string;
  kpiLptp: string;
  kpiLptpFg: string;
  // Chart palette
  chart: [string, string, string, string, string, string, string, string];
  metaThemeColor: string;
}

export const THEME_PRESETS: Record<ThemePresetId, { label: string; light: ThemePalette; dark: ThemePalette }> = {
  'orange-navy': {
    label: 'Orange + Deep Navy',
    light: {
      primary: '#C2410C',
      primaryHover: '#9A3412',
      primaryForeground: '#FFFFFF',
      brand: '#EA580C',
      accent: '#F97316',
      primarySoft: '#FFEDD5',
      ring: '#EA580C', // Adjusted from #F97316 (2.80:1 on white) to #EA580C (3.56:1 >= 3.0:1 AA)
      navy900: '#0F172A',
      navy800: '#1E293B',
      navy700: '#334155',
      background: '#F8FAFC',
      surface: '#FFFFFF',
      surface2: '#F1F5F9',
      border: '#E2E8F0',
      borderStrong: '#CBD5E1',
      foreground: '#0F172A',
      foregroundSecondary: '#334155',
      mutedForeground: '#4E5D73', // Adjusted from #64748B (4.34:1 on #F1F5F9) to #4E5D73 (>= 5.5:1 AA)
      sidebarBg: '#0F172A',
      sidebarFg: '#CBD5E1',
      sidebarHoverBg: '#1E293B',
      sidebarActiveBg: '#1E293B',
      sidebarActiveFg: '#FFFFFF',
      sidebarIndicator: '#F97316',
      sidebarActiveIcon: '#FB923C',
      topbarBg: '#FFFFFF',
      topbarIcon: '#334155',
      badgeBg: '#C2410C', // #EA580C is 3.56:1 with white, so #C2410C (5.17:1) meets AA
      badgeFg: '#FFFFFF',
      selectionBg: '#FFEDD5',
      selectionFg: '#0F172A',
      glassBg: 'rgba(255, 255, 255, 0.88)',
      glassBorder: '#E2E8F0',
      success: '#16A34A',
      successFg: '#15803D',
      warning: '#CA8A04',
      warningFg: '#854D0E',
      danger: '#DC2626',
      dangerFg: '#B91C1C',
      info: '#0284C7',
      infoFg: '#0369A1',
      // Subtle dark scrim overlay ensures >=4.5:1 white text contrast across bright gradient ends
      kpiPtp: 'linear-gradient(135deg, rgba(2,6,23,0.34), rgba(2,6,23,0.44)), linear-gradient(135deg, #047857 0%, #10B981 100%)',
      kpiCbk: 'linear-gradient(135deg, rgba(2,6,23,0.34), rgba(2,6,23,0.44)), linear-gradient(135deg, #0369A1 0%, #0EA5E9 100%)',
      kpiBptp: 'linear-gradient(135deg, rgba(2,6,23,0.28), rgba(2,6,23,0.38)), linear-gradient(135deg, #B91C1C 0%, #EF4444 100%)',
      kpiLptp: 'linear-gradient(135deg, #CA8A04 0%, #FACC15 100%)',
      kpiLptpFg: '#0F172A',
      // #0EA5E9 (2.77:1) -> #0284C7 (4.12:1) and #CA8A04 (2.94:1) -> #A16207 (4.92:1) for >=3:1 AA UI contrast on white
      chart: ['#EA580C', '#0284C7', '#0F766E', '#A16207', '#7C3AED', '#DB2777', '#16A34A', '#64748B'],
      metaThemeColor: '#0F172A',
    },
    dark: {
      primary: '#F97316',
      primaryHover: '#FB923C',
      primaryForeground: '#0F172A',
      brand: '#FB923C',
      accent: '#F97316',
      primarySoft: 'rgba(249, 115, 22, 0.15)',
      ring: '#F97316',
      navy900: '#0F172A',
      navy800: '#1E293B',
      navy700: '#334155',
      background: '#020617',
      surface: '#0F172A',
      surface2: '#1E293B',
      border: '#1E293B',
      borderStrong: '#334155',
      foreground: '#F8FAFC',
      foregroundSecondary: '#CBD5E1',
      mutedForeground: '#94A3B8',
      sidebarBg: '#020617',
      sidebarFg: '#CBD5E1',
      sidebarHoverBg: '#1E293B',
      sidebarActiveBg: '#1E293B',
      sidebarActiveFg: '#FFFFFF',
      sidebarIndicator: '#F97316',
      sidebarActiveIcon: '#FB923C',
      topbarBg: '#0F172A',
      topbarIcon: '#CBD5E1',
      badgeBg: '#F97316',
      badgeFg: '#0F172A',
      selectionBg: 'rgba(249, 115, 22, 0.25)',
      selectionFg: '#F8FAFC',
      glassBg: 'rgba(15, 23, 42, 0.88)',
      glassBorder: '#1E293B',
      success: '#16A34A',
      successFg: '#4ADE80',
      warning: '#CA8A04',
      warningFg: '#FACC15',
      danger: '#DC2626',
      dangerFg: '#F87171',
      info: '#0284C7',
      infoFg: '#38BDF8',
      kpiPtp: 'linear-gradient(135deg, rgba(2,6,23,0.34), rgba(2,6,23,0.44)), linear-gradient(135deg, #047857 0%, #10B981 100%)',
      kpiCbk: 'linear-gradient(135deg, rgba(2,6,23,0.34), rgba(2,6,23,0.44)), linear-gradient(135deg, #0369A1 0%, #0EA5E9 100%)',
      kpiBptp: 'linear-gradient(135deg, rgba(2,6,23,0.28), rgba(2,6,23,0.38)), linear-gradient(135deg, #B91C1C 0%, #EF4444 100%)',
      kpiLptp: 'linear-gradient(135deg, #CA8A04 0%, #FACC15 100%)',
      kpiLptpFg: '#0F172A',
      chart: ['#FB923C', '#38BDF8', '#2DD4BF', '#FACC15', '#A78BFA', '#F472B6', '#4ADE80', '#94A3B8'],
      metaThemeColor: '#020617',
    },
  },
};

export function hexToHslTriplet(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}
