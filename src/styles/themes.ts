export type ThemePresetId = 'solvance-light-charcoal';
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
  sidebarMuted: string;
  sidebarLine: string;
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
  success: string;
  successFg: string;
  warning: string;
  warningFg: string;
  danger: string;
  dangerFg: string;
  info: string;
  infoFg: string;
  kpiPtp: string;
  kpiCbk: string;
  kpiBptp: string;
  kpiLptp: string;
  kpiLptpFg: string;
  chart: [string, string, string, string, string, string, string, string];
  metaThemeColor: string;
}

export const THEME_PRESETS: Record<ThemePresetId, { label: string; light: ThemePalette; dark: ThemePalette }> = {
  'solvance-light-charcoal': {
    label: 'Solvance Light + Charcoal',
    light: {
      primary: '#C2410C',
      primaryHover: '#9A3412',
      primaryForeground: '#FFFFFF',
      brand: '#EA580C',
      accent: '#F97316',
      primarySoft: '#FFF7ED',
      ring: '#EA580C', // Adjusted from #F97316 (2.80:1) to #EA580C (3.56:1 >= 3.0:1 AA)
      navy900: '#0F172A',
      navy800: '#1E293B',
      navy700: '#334155',
      background: '#F6F7FB',
      surface: '#FFFFFF',
      surface2: '#F1F5F9',
      border: '#E8ECF2',
      borderStrong: '#CBD5E1',
      foreground: '#0F172A',
      foregroundSecondary: '#334155',
      mutedForeground: '#4E5D73', // Adjusted from #64748B (4.34:1 on #F1F5F9) for >= 4.5:1 AA
      sidebarBg: '#1C1917',
      sidebarFg: '#D6D3D1',
      sidebarMuted: '#A8A29E',
      sidebarLine: '#292524',
      sidebarHoverBg: '#292524',
      sidebarActiveBg: '#292524',
      sidebarActiveFg: '#FFFFFF',
      sidebarIndicator: '#F97316',
      sidebarActiveIcon: '#EA580C',
      topbarBg: '#FFFFFF',
      topbarIcon: '#334155',
      badgeBg: '#C2410C',
      badgeFg: '#FFFFFF',
      selectionBg: '#FFF7ED',
      selectionFg: '#0F172A',
      glassBg: 'rgba(255, 255, 255, 0.90)',
      glassBorder: '#E8ECF2',
      success: '#16A34A',
      successFg: '#15803D',
      warning: '#CA8A04',
      warningFg: '#854D0E',
      danger: '#DC2626',
      dangerFg: '#B91C1C',
      info: '#0284C7',
      infoFg: '#0369A1',
      kpiPtp: 'linear-gradient(135deg, rgba(2,6,23,0.34), rgba(2,6,23,0.44)), linear-gradient(135deg, #047857 0%, #10B981 100%)',
      kpiCbk: 'linear-gradient(135deg, rgba(2,6,23,0.34), rgba(2,6,23,0.44)), linear-gradient(135deg, #0369A1 0%, #0EA5E9 100%)',
      kpiBptp: 'linear-gradient(135deg, rgba(2,6,23,0.28), rgba(2,6,23,0.38)), linear-gradient(135deg, #B91C1C 0%, #EF4444 100%)',
      kpiLptp: 'linear-gradient(135deg, #CA8A04 0%, #FACC15 100%)',
      kpiLptpFg: '#0F172A',
      chart: ['#EA580C', '#0284C7', '#0F766E', '#A16207', '#7C3AED', '#DB2777', '#16A34A', '#64748B'],
      metaThemeColor: '#FFFFFF',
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
      border: '#334155',
      borderStrong: '#475569',
      foreground: '#F8FAFC',
      foregroundSecondary: '#CBD5E1',
      mutedForeground: '#94A3B8',
      sidebarBg: '#0C0A09',
      sidebarFg: '#D6D3D1',
      sidebarMuted: '#A8A29E',
      sidebarLine: '#292524',
      sidebarHoverBg: '#1C1917',
      sidebarActiveBg: '#292524',
      sidebarActiveFg: '#FFFFFF',
      sidebarIndicator: '#F97316',
      sidebarActiveIcon: '#FB923C',
      topbarBg: '#0F172A',
      topbarIcon: '#CBD5E1',
      badgeBg: '#F97316',
      badgeFg: '#0F172A',
      selectionBg: 'rgba(249, 115, 22, 0.25)',
      selectionFg: '#F8FAFC',
      glassBg: 'rgba(15, 23, 42, 0.90)',
      glassBorder: '#334155',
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
