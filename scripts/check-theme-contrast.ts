import { THEME_PRESETS, ThemePalette } from '../src/styles/themes';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseColor(input: string, baseBg: Rgb = { r: 255, g: 255, b: 255 }): Rgb {
  const trimmed = input.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }
  const rgba = trimmed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (rgba) {
    const r = Number(rgba[1]);
    const g = Number(rgba[2]);
    const b = Number(rgba[3]);
    const a = rgba[4] !== undefined ? Number(rgba[4]) : 1;
    return {
      r: Math.round(r * a + baseBg.r * (1 - a)),
      g: Math.round(g * a + baseBg.g * (1 - a)),
      b: Math.round(b * a + baseBg.b * (1 - a)),
    };
  }
  throw new Error(`Unsupported color format: ${input}`);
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

function buildPairs(mode: 'light' | 'dark', p: ThemePalette): CheckPair[] {
  const surface = parseColor(p.surface);
  const bg = parseColor(p.background);
  const surface2 = parseColor(p.surface2);
  const sidebarBg = parseColor(p.sidebarBg);
  const sidebarActiveBg = parseColor(p.sidebarActiveBg);
  const topbarBg = parseColor(p.topbarBg);
  const scrimDark = { r: 2, g: 6, b: 23 };

  const pairs: CheckPair[] = [
    { name: `[${mode}] Body foreground on background`, fg: parseColor(p.foreground), bg, minRatio: 4.5 },
    { name: `[${mode}] Body foreground on surface`, fg: parseColor(p.foreground), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Secondary foreground on surface`, fg: parseColor(p.foregroundSecondary), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Muted foreground on surface`, fg: parseColor(p.mutedForeground), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Muted foreground on surface-2`, fg: parseColor(p.mutedForeground), bg: surface2, minRatio: 4.5 },
    { name: `[${mode}] Primary button foreground on primary`, fg: parseColor(p.primaryForeground), bg: parseColor(p.primary), minRatio: 4.5 },
    { name: `[${mode}] Primary link on surface`, fg: parseColor(mode === 'light' ? p.primary : p.brand), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Sidebar text on sidebar-bg`, fg: parseColor(p.sidebarFg), bg: sidebarBg, minRatio: 4.5 },
    { name: `[${mode}] Sidebar active text on sidebar-active-bg`, fg: parseColor(p.sidebarActiveFg), bg: sidebarActiveBg, minRatio: 4.5 },
    { name: `[${mode}] Sidebar active icon on sidebar-active-bg`, fg: parseColor(p.sidebarActiveIcon), bg: sidebarActiveBg, minRatio: 3.0 },
    { name: `[${mode}] Sidebar 3px indicator on sidebar-active-bg`, fg: parseColor(p.sidebarIndicator), bg: sidebarActiveBg, minRatio: 3.0 },
    { name: `[${mode}] Topbar icons on topbar-bg`, fg: parseColor(p.topbarIcon), bg: topbarBg, minRatio: 3.0 },
    { name: `[${mode}] Badge text on badge-bg`, fg: parseColor(p.badgeFg), bg: parseColor(p.badgeBg), minRatio: 4.5 },
    { name: `[${mode}] Focus ring on surface`, fg: parseColor(p.ring), bg: surface, minRatio: 3.0 },
    { name: `[${mode}] Status success text on surface`, fg: parseColor(p.successFg), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Status warning text on surface`, fg: parseColor(p.warningFg), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Status danger text on surface`, fg: parseColor(p.dangerFg), bg: surface, minRatio: 4.5 },
    { name: `[${mode}] Status info text on surface`, fg: parseColor(p.infoFg), bg: surface, minRatio: 4.5 },
    // KPI cards (white text on scrimmed bright end stop; navy text on gold LPTP)
    { name: `[${mode}] KPI PTP white on brightest scrimmed stop (#10B981 + 44% scrim)`, fg: { r: 255, g: 255, b: 255 }, bg: blendOver(scrimDark, parseColor('#10B981'), 0.44), minRatio: 4.5 },
    { name: `[${mode}] KPI CBK white on brightest scrimmed stop (#0EA5E9 + 44% scrim)`, fg: { r: 255, g: 255, b: 255 }, bg: blendOver(scrimDark, parseColor('#0EA5E9'), 0.44), minRatio: 4.5 },
    { name: `[${mode}] KPI BPTP white on brightest scrimmed stop (#EF4444 + 38% scrim)`, fg: { r: 255, g: 255, b: 255 }, bg: blendOver(scrimDark, parseColor('#EF4444'), 0.38), minRatio: 4.5 },
    { name: `[${mode}] KPI LPTP navy on start stop (#CA8A04)`, fg: parseColor(p.kpiLptpFg), bg: parseColor('#CA8A04'), minRatio: 4.5 },
    { name: `[${mode}] KPI LPTP navy on end stop (#FACC15)`, fg: parseColor(p.kpiLptpFg), bg: parseColor('#FACC15'), minRatio: 4.5 },
  ];

  // Chart series visibility >= 3:1 against surface
  p.chart.forEach((hex, idx) => {
    pairs.push({
      name: `[${mode}] Chart series ${idx + 1} (${hex}) on surface`,
      fg: parseColor(hex),
      bg: surface,
      minRatio: 3.0,
    });
  });

  return pairs;
}

const preset = THEME_PRESETS['solvance-light-charcoal'];
const allPairs = [...buildPairs('light', preset.light), ...buildPairs('dark', preset.dark)];

let failed = 0;
for (const pair of allPairs) {
  const ratio = contrastRatio(pair.fg, pair.bg);
  const ok = ratio >= pair.minRatio;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${ratio.toFixed(2)}:1 (min ${pair.minRatio}:1) — ${pair.name}`);
}

console.log(`\nChecked ${allPairs.length} pairs: ${allPairs.length - failed} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
