# CollectIQ — Orange + Deep Navy Theme Audit

## 1. Replaced Hard-Coded Colors & Palette Classes

| File | Original Value | Replacement Token / Class |
| --- | --- | --- |
| `src/styles/tokens.css` | `#0b5c8e`, `#094a73`, `#38bdf8`, `#0ea5e9`, `#082f49`, `#f4f7fb`, `#0b1120` | Orange + Deep Navy CSS variables (`--primary: #C2410C` / `#F97316`, `--navy-900: #0F172A`, `--background: #F8FAFC` / `#020617`, `--sidebar-bg`, `--topbar-bg`, `--chart-1..8`) |
| `src/styles/tokens.css` | `--kpi-ptp/cbk/bptp/lptp` old blue/rose/amber gradients | PTP (`#047857 → #10B981` + scrim), CBK (`#0369A1 → #0EA5E9` + scrim), BPTP (`#B91C1C → #EF4444` + scrim), LPTP (`#CA8A04 → #FACC15` + `#0F172A` navy fg) |
| `src/features/dashboard/components/KpiCard.tsx` | `text-white` on all cards, `stroke="#ffffff"` | `color: isLptp ? 'var(--kpi-lptp-fg)' : '#FFFFFF'`, `bg-navy-900/15 text-navy-900` pill on LPTP |
| `src/features/dashboard/components/DpSummaryCard.tsx` | Server hexes, `text-emerald-600` | `var(--chart-1..8)` per slice/legend, `text-success-fg`, `text-primary dark:text-brand` |
| `src/features/dashboard/AnalysisPage.tsx` | `#0B5C8E`, `#10B981`, `#0891B2`, `#F59E0B` | `var(--chart-1)`, `var(--chart-3)`, `var(--chart-2)`, `var(--chart-4)`, `var(--border)`, `var(--muted-foreground)` |
| `src/features/payments/PaymentsPage.tsx` | `#10B981`, `#0B5C8E` | `var(--chart-7)`, `var(--chart-1)`, `var(--border)`, `var(--muted-foreground)` |
| `src/features/field-work/FieldWorkPage.tsx` | `#0B5C8E`, `#10B981`, `#F59E0B`, `text-emerald-600` | CSS variable lookup (`--primary`, `--success`, `--warning`), `text-success-fg` |
| `src/lib/utils.ts` | `headStyles: { fillColor: [11, 92, 142] }` | `headStyles: { fillColor: [15, 23, 42] }` (Deep Navy `#0F172A`) |
| `server/src/data/mockDb.ts` | `FLOW_COLORS` starting `#0B5C8E` | `['#EA580C', '#0284C7', '#0F766E', '#A16207', '#7C3AED', '#DB2777', '#16A34A', '#64748B']` |
| `src/features/auth/LoginPage.tsx` | Plain `bg-bg` page | Deep navy gradient (`--navy-900 → --navy-800`) + orange ambient glow + white card + primary orange button |
| `src/components/layout/Sidebar.tsx` | `bg-bg-surface`, `bg-primary` active item | `bg-sidebar` (`#0F172A`/`#020617`), `bg-sidebar-active` (`#1E293B`), 3px `bg-sidebar-indicator` (`#F97316`), `text-sidebar-activeIcon` (`#FB923C`) |
| `src/components/layout/TopBar.tsx` | `emerald-500`, `rose-500`, `sky-500`, `amber-500`, `slate-400`, `bg-primary` badges | `bg-topbar`, `text-topbar-icon`, `bg-badge text-badge-fg`, `bg-success/warning/danger/info` |
| `src/components/telephony/SoftphoneWidget.tsx` | `emerald-*`, `amber-*`, `slate-950/50` | Navy surface (`bg-navy-900`), `bg-success` Answer, `bg-danger` Hang-up/Reject, orange pulsing ring (`ring-accent`), `text-sidebar-activeIcon` timer/mute |
| `src/components/ui/Primitives.tsx` | `emerald-*`, `amber-*`, `rose-*`, `sky-*`, `slate-950/*` | Semantic status tokens + required status icons on `Badge`, `bg-[var(--backdrop)]` |
| `src/components/drawers/*`, `DashboardPage.tsx`, `ReportsPage.tsx`, `CallLogPage.tsx`, `SupervisorBoardPage.tsx`, `TelephonySettingsPage.tsx`, `CommandPalette.tsx` | `emerald-*`, `amber-*`, `sky-*`, `slate-950/50` | `text-success-fg`, `text-warning-fg`, `text-info-fg`, `bg-[var(--backdrop)]`, `text-primary dark:text-brand` |
| `index.html`, `public/favicon.svg` | Default Vite favicon & no `theme-color` | Navy + Orange `favicon.svg`, `<meta name="theme-color">`, inline FOUC-prevention script |

**Total hard-coded color occurrences replaced**: **74+** across CSS, TypeScript/React components, charts, Leaflet map, PDF export, and server mock data.

## 2. WCAG 2.2 AA Adjustments (`npm run theme:contrast`)
Running `npm run theme:contrast` (62 pairs across Light & Dark modes) flagged 5 pairs below AA, which were adjusted cleanly:
1. **TopBar Badge Background (Light)**: `#EA580C` with white 12px text measured `3.56:1` (< `4.5:1`) → used `#C2410C` (`5.18:1` PASS).
2. **Muted Foreground on `--surface-2` (Light)**: `#64748B` on `#F1F5F9` measured `4.34:1` (< `4.5:1`) → adjusted to `#4E5D73` (`6.11:1` PASS).
3. **Focus Ring on White Surface (Light)**: `#F97316` on `#FFFFFF` measured `2.80:1` (< `3.0:1`) → adjusted to `#EA580C` (`3.56:1` PASS).
4. **Chart Series 2 & 4 (Light)**: `#0EA5E9` (`2.77:1`) → `#0284C7` (`4.10:1` PASS); `#CA8A04` (`2.94:1`) → `#A16207` (`4.92:1` PASS).
5. **KPI Cards (PTP / CBK / BPTP)**: Added subtle dark scrim overlay (`rgba(2,6,23,0.34–0.44)`) over bright gradient ends (`#10B981`, `#0EA5E9`, `#EF4444`) so white text stays `6.57:1–7.82:1` PASS across the entire card.
