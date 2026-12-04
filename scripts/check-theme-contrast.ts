import { CLEAN_DAYLIGHT_THEME, ThemePalette } from '../src/styles/themes';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseColor(input: string): Rgb {
  const hex = input.trim().slice(1);
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function blendOver(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(c1: Rgb, c2: Rgb): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

interface CheckPair {
  name: string;
  fg: Rgb;
  bg: Rgb;
  minRatio: number;
}

function buildPairs(p: ThemePalette): CheckPair[] {
  const surface = parseColor(p.surface);
  const bg = parseColor(p.background);
  const sidebarBg = parseColor(p.sidebarBg);
  const sidebarActiveBg = parseColor(p.sidebarActiveBg);
  const topbarBg = parseColor(p.topbarBg);
  const scrimDark = { r: 2, g: 6, b: 23 };

  return [
    { name: '[light] Body foreground on background', fg: parseColor(p.foreground), bg, minRatio: 4.5 },
    { name: '[light] Body foreground on surface', fg: parseColor(p.foreground), bg: surface, minRatio: 4.5 },
    { name: '[light] Secondary foreground on surface', fg: parseColor(p.foregroundSecondary), bg: surface, minRatio: 4.5 },
    { name: '[light] Muted foreground on surface', fg: parseColor(p.mutedForeground), bg: surface, minRatio: 4.5 },
    { name: '[light] Muted foreground on background', fg: parseColor(p.mutedForeground), bg, minRatio: 4.5 },
    { name: '[light] Primary button foreground on primary', fg: parseColor(p.primaryForeground), bg: parseColor(p.primary), minRatio: 4.5 },
    { name: '[light] Primary hover foreground on primary-hover', fg: parseColor(p.primaryForeground), bg: parseColor(p.primaryHover), minRatio: 4.5 },
    { name: '[light] Primary link on surface', fg: parseColor(p.primary), bg: surface, minRatio: 4.5 },
    { name: '[light] Primary text on primary-soft (#F5F3FF)', fg: parseColor(p.primary), bg: parseColor(p.primarySoft), minRatio: 4.5 },
    { name: '[light] Sidebar inactive text on sidebar-bg (#131122)', fg: parseColor(p.sidebarFg), bg: sidebarBg, minRatio: 4.5 },
    { name: '[light] Sidebar active text on sidebar-active-bg (#6D28D9)', fg: parseColor(p.sidebarActiveFg), bg: sidebarActiveBg, minRatio: 4.5 },
    { name: '[light] Sidebar active icon on sidebar-active-bg (#6D28D9)', fg: parseColor(p.sidebarActiveIcon), bg: sidebarActiveBg, minRatio: 3.0 },
    { name: '[light] Topbar icons on topbar-bg', fg: parseColor(p.topbarIcon), bg: topbarBg, minRatio: 3.0 },
    { name: '[light] Badge text on badge-bg', fg: parseColor(p.badgeFg), bg: parseColor(p.badgeBg), minRatio: 4.5 },
    { name: '[light] Focus ring on surface', fg: parseColor(p.ring), bg: surface, minRatio: 3.0 },
    { name: '[light] Success pill (#15803D on #DCFCE7)', fg: parseColor(p.successFg), bg: parseColor(p.successSoft), minRatio: 4.5 },
    { name: '[light] Warning pill (#B45309 on #FEF3C7)', fg: parseColor(p.warningFg), bg: parseColor(p.warningSoft), minRatio: 4.5 },
    { name: '[light] Error pill (#B91C1C on #FEE2E2)', fg: parseColor(p.dangerFg), bg: parseColor(p.dangerSoft), minRatio: 4.5 },
    { name: '[light] Info/Neutral pill (#334155 on #F1F5F9)', fg: parseColor(p.infoFg), bg: parseColor(p.infoSoft), minRatio: 4.5 },
    { name: '[light] KPI PTP white on brightest scrimmed stop', fg: { r: 255, g: 255, b: 255 }, bg: blendOver(scrimDark, parseColor('#10B981'), 0.44), minRatio: 4.5 },
    { name: '[light] KPI CBK white on brightest scrimmed stop', fg: { r: 255, g: 255, b: 255 }, bg: blendOver(scrimDark, parseColor('#2563EB'), 0.44), minRatio: 4.5 },
    { name: '[light] KPI BPTP white on brightest scrimmed stop', fg: { r: 255, g: 255, b: 255 }, bg: blendOver(scrimDark, parseColor('#EF4444'), 0.38), minRatio: 4.5 },
    { name: '[light] KPI LPTP navy on start stop (#CA8A04)', fg: parseColor(p.kpiLptpFg), bg: parseColor('#CA8A04'), minRatio: 4.5 },
    { name: '[light] Chart series 1 (#6D28D9) on surface', fg: parseColor(p.chart[0]), bg: surface, minRatio: 3.0 },
  ];
}

const pairs = buildPairs(CLEAN_DAYLIGHT_THEME);
let failed = 0;

for (const pair of pairs) {
  const ratio = contrastRatio(pair.fg, pair.bg);
  const ok = ratio >= pair.minRatio;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${ratio.toFixed(2)}:1 (min ${pair.minRatio}:1) — ${pair.name}`);
}

console.log(`\nChecked ${pairs.length} pairs: ${pairs.length - failed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
