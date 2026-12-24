import {
  Activity,
  Award,
  BarChart3,
  CheckSquare,
  CreditCard,
  Crown,
  FileBarChart2,
  GitBranch,
  History,
  LayoutDashboard,
  MapPin,
  PhoneCall,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  superAdminOnly?: boolean;
  agencyAdminOnly?: boolean;
  adminOrManagerOnly?: boolean;
  accentBadge?: boolean;
  children?: { label: string; path: string }[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      {
        label: 'Dashboard',
        path: '/',
        icon: LayoutDashboard,
        children: [
          { label: 'Dashboard', path: '/' },
          { label: 'Analysis', path: '/analysis' },
          { label: 'Search AC', path: '/search-ac' },
          { label: 'Search CR', path: '/search-cr' },
        ],
      },
      { label: 'Allocations', path: '/allocations', icon: Users },
    ],
  },
  {
    title: 'Smart Suite',
    items: [
      { label: 'Smart Rewards', path: '/smart-rewards', icon: Award },
      { label: 'SmartRMI', path: '/smart-rmi', icon: Radio },
      { label: 'Assessment', path: '/assessment', icon: Activity },
      { label: 'Milestone', path: '/milestone', icon: Target },
      { label: 'SmartOBD', path: '/smart-obd', icon: PhoneCall },
      {
        label: 'Portfolio Settings',
        path: '/portfolio-settings',
        icon: Sliders,
        adminOrManagerOnly: true,
        accentBadge: true,
        children: [
          { label: 'Set DP Codes', path: '/portfolio-settings/dp-codes' },
          { label: 'Excel to CSV Tool', path: '/portfolio-settings/excel-to-csv' },
          { label: 'Create Portfolio', path: '/portfolio-settings/create' },
          { label: 'Set Values', path: '/portfolio-settings/set-values' },
          { label: 'Transfer Accounts', path: '/portfolio-settings/transfer' },
          { label: 'Portfolio List', path: '/portfolio-settings/list' },
          { label: 'Revert Policy', path: '/portfolio-settings/revert-policy' },
          { label: 'Random Allocation', path: '/portfolio-settings/random-allocation' },
          { label: 'Shuffle or Revert', path: '/portfolio-settings/shuffle-revert' },
          { label: 'Archive Portfolio', path: '/portfolio-settings/archive' },
          { label: 'Data Visibility', path: '/portfolio-settings/data-visibility' },
          { label: 'Campaign Format', path: '/portfolio-settings/campaign-format' },
          { label: 'Manual Format', path: '/portfolio-settings/manual-format' },
        ],
      },
    ],
  },
  {
    title: 'Operations',
    items: [
      { label: 'Field Work', path: '/field-work', icon: MapPin },
      {
        label: 'Tasks',
        path: '/tasks',
        icon: CheckSquare,
        children: [
          { label: 'CBK List', path: '/tasks/cbk' },
          { label: 'PTP List', path: '/tasks/ptp' },
          { label: 'BPTP List', path: '/tasks/bptp' },
          { label: 'Trace List', path: '/tasks/trace' },
          { label: 'Refusal List', path: '/tasks/refusal' },
        ],
      },
      {
        label: 'Payments',
        path: '/payments',
        icon: CreditCard,
        children: [
          { label: 'Paid Accounts', path: '/payments/paid-accounts' },
          { label: 'Paid File List', path: '/payments/paid-files' },
          { label: 'Payment Reversal', path: '/payments/reversals' },
        ],
      },
      { label: 'Call Logs', path: '/call-logs', icon: PhoneCall },
      { label: 'Supervisor Board', path: '/supervisor-board', icon: Activity },
      {
        label: 'Reports',
        path: '/reports',
        icon: FileBarChart2,
        children: [
          { label: 'For the Day (FTD)', path: '/reports/ftd' },
          { label: 'Flow Report', path: '/reports/flow' },
          { label: 'Vintage Report', path: '/reports/vintage' },
          { label: 'By Portfolio', path: '/reports/by-portfolio' },
          { label: 'By Staff', path: '/reports/by-staff' },
          { label: 'By Team', path: '/reports/by-team' },
          { label: 'FOS Report', path: '/reports/fos' },
          { label: 'Agent Performance', path: '/reports/agent-performance' },
          { label: 'Transcript Report', path: '/reports/transcript' },
        ],
      },
      {
        label: 'History',
        path: '/history',
        icon: History,
        children: [
          { label: '01 Log History', path: '/history/01_log_history' },
          { label: '02 Call History', path: '/history/02_call_history' },
          { label: '03 Call History Details', path: '/history/03_call_history_details' },
          { label: '04 Dialed Responses', path: '/history/04_dialed_responses' },
          { label: '05 All Calls History', path: '/history/05_all_calls_history' },
          { label: '06 Incoming SIP Call', path: '/history/06_incoming_sip_call' },
          { label: '07 Inbound Calls', path: '/history/07_inbound_calls' },
          { label: '08 Paid History', path: '/history/08_paid_history' },
          { label: '09 Settlement History', path: '/history/09_settlement_history' },
          { label: '10 PTP History', path: '/history/10_ptp_history' },
          { label: '11 CBK History', path: '/history/11_cbk_history' },
          { label: '12 Trace History', path: '/history/12_trace_history' },
          { label: '13 Allocation History', path: '/history/13_allocation_history' },
          { label: '14 User Activities', path: '/history/14_user_activities' },
          { label: '15 Dialer History', path: '/history/15_dialer_history' },
          { label: '16 Dialer Logs', path: '/history/16_dialer_logs' },
          { label: '17 Dialer Responses', path: '/history/17_dialer_responses' },
        ],
      },
    ],
  },
  {
    title: 'System',
    items: [
      { label: 'Voice Credits', path: '/voice-credits', icon: Wallet, superAdminOnly: true },
      { label: 'My Employees', path: '/my-employees', icon: Users, agencyAdminOnly: true },
      { label: 'Invoices', path: '/invoices', icon: Wallet, adminOrManagerOnly: true },
      { label: 'Settings', path: '/settings', icon: Settings, adminOrManagerOnly: true },
      { label: 'Telephony Settings', path: '/telephony-settings', icon: Settings },
      { label: 'Auto Allocation', path: '/auto-allocation', icon: GitBranch },
      { label: 'Subscription Plans', path: '/subscription-plans', icon: Crown, superAdminOnly: true },
      { label: 'Administration', path: '/administration', icon: ShieldCheck, superAdminOnly: true },
    ],
  },
];

export const FLAT_ROUTES = NAV_GROUPS.flatMap((g) =>
  g.items.flatMap((item) =>
    item.children
      ? item.children.map((c) => ({ label: c.label, path: c.path, group: g.title }))
      : [{ label: item.label, path: item.path, group: g.title }],
  ),
);

export { BarChart3, Search, Settings };
