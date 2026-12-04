export type ThemePresetId = 'clean-daylight';
export type AppearanceMode = 'light';

export interface ThemePalette {
  primary: string;
  primaryHover: string;
  primaryForeground: string;
  brand: string;
  accent: string;
  primarySoft: string;
  ring: string;
  background: string;
  surface: string;
  surface2: string;
  border: string;
  borderStrong: string;
  foreground: string;
  foregroundSecondary: string;
  mutedForeground: string;
  placeholder: string;
  sidebarBg: string;
  sidebarFg: string;
  sidebarMuted: string;
  sidebarLine: string;
  sidebarHoverBg: string;
  sidebarActiveBg: string;
  sidebarActiveFg: string;
  sidebarActiveIcon: string;
  topbarBg: string;
  topbarIcon: string;
  badgeBg: string;
  badgeFg: string;
  success: string;
  successFg: string;
  successSoft: string;
  warning: string;
  warningFg: string;
  warningSoft: string;
  danger: string;
  dangerFg: string;
  dangerSoft: string;
  info: string;
  infoFg: string;
  infoSoft: string;
  kpiLptpFg: string;
  chart: [string, string, string, string, string, string, string, string];
  metaThemeColor: string;
}

export const CLEAN_DAYLIGHT_THEME: ThemePalette = {
  primary: '#2563EB',
  primaryHover: '#1D4ED8',
  primaryForeground: '#FFFFFF',
  brand: '#2563EB',
  accent: '#2563EB',
  primarySoft: '#EFF6FF',
  ring: '#2563EB',
  background: '#F8FAFC',
  surface: '#FFFFFF',
  surface2: '#F1F5F9',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  foreground: '#0F172A',
  foregroundSecondary: '#334155',
  mutedForeground: '#64748B',
  placeholder: '#94A3B8',
  sidebarBg: '#FFFFFF',
  sidebarFg: '#475569',
  sidebarMuted: '#64748B',
  sidebarLine: '#E2E8F0',
  sidebarHoverBg: '#F1F5F9',
  sidebarActiveBg: '#2563EB',
  sidebarActiveFg: '#FFFFFF',
  sidebarActiveIcon: '#FFFFFF',
  topbarBg: '#FFFFFF',
  topbarIcon: '#475569',
  badgeBg: '#2563EB',
  badgeFg: '#FFFFFF',
  success: '#15803D',
  successFg: '#15803D',
  successSoft: '#DCFCE7',
  warning: '#B45309',
  warningFg: '#B45309',
  warningSoft: '#FEF3C7',
  danger: '#B91C1C',
  dangerFg: '#B91C1C',
  dangerSoft: '#FEE2E2',
  info: '#2563EB',
  infoFg: '#334155',
  infoSoft: '#F1F5F9',
  kpiLptpFg: '#0F172A',
  chart: ['#2563EB', '#DBEAFE', '#0F766E', '#B45309', '#7C3AED', '#DB2777', '#15803D', '#64748B'],
  metaThemeColor: '#FFFFFF',
};

export const THEME_PRESETS: Record<ThemePresetId, { label: string; light: ThemePalette }> = {
  'clean-daylight': {
    label: 'Clean Daylight Minimal',
    light: CLEAN_DAYLIGHT_THEME,
  },
};
