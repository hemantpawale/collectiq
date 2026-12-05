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
      { label: 'Tasks', path: '/tasks', icon: CheckSquare },
      { label: 'Payments', path: '/payments', icon: CreditCard },
      { label: 'Call Logs', path: '/call-logs', icon: PhoneCall },
      { label: 'Supervisor Board', path: '/supervisor-board', icon: Activity },
      { label: 'Reports', path: '/reports', icon: FileBarChart2 },
      { label: 'History', path: '/history', icon: History },
    ],
  },
  {
    title: 'System',
    items: [
      { label: 'Voice Credits', path: '/voice-credits', icon: Wallet, superAdminOnly: true },
      { label: 'My Employees', path: '/my-employees', icon: Users, agencyAdminOnly: true },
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
