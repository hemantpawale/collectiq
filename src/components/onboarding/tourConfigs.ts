import { Role } from '@/types';

export interface TourStep {
  target: string;
  title: string;
  description: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center';
  route?: string;
  roles?: Role[];
  allowInteraction?: boolean;
  isSidebarItem?: boolean;
}

export interface PageTourConfig {
  pageKey: string;
  title: string;
  subtitle?: string;
  steps: TourStep[];
}

export const PAGE_TOUR_CONFIGS: Record<string, PageTourConfig> = {
  dashboard: {
    pageKey: 'dashboard',
    title: 'Welcome & Plan Overview',
    subtitle: 'Your recovery command center at a glance.',
    steps: [
      {
        target: 'body',
        title: 'Welcome to Solvance!',
        description:
          'Your agency workspace is active. Let us take a quick 6-step tour of your recovery command center, plan status, and daily tools.',
        placement: 'center',
      },
      {
        target: '[data-tour="plan-badge"]',
        title: 'Active Plan & Seat Usage',
        description:
          'Track your selected subscription plan, active team seats, and next renewal date right from the top bar.',
        placement: 'bottom',
        roles: ['Agency Admin', 'Admin'],
      },
      {
        target: '[data-tour="search-trigger"]',
        title: 'Quick Search (Ctrl+K)',
        description:
          'Jump to any borrower account, CR number, or page instantly from anywhere using Ctrl+K.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="dashboard-kpis"]',
        title: 'Recovery KPI Cards (PTP / CBK / BPTP / LPTP)',
        description:
          'Monitor Promises to Pay, Callbacks, Broken PTPs, and Late PTPs in real time. Click any card to drill into matching accounts.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="dashboard-filters"]',
        title: 'Portfolio Filters & Period Toggle',
        description:
          'Slice performance by Portfolio, Campaign, Bucket, or switch between Today and This Period views.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="dashboard-chart"]',
        title: 'Recovery Trends & DP Code Summary',
        description:
          'Inspect disposition trends in Chart or Grid view and review the full DP Code breakdown below.',
        placement: 'top',
      },
      {
        target: '[data-tour="softphone-trigger"]',
        title: 'Built-in WebRTC Softphone',
        description:
          'Place outbound calls, receive callbacks, log dispositions, and sync recordings without leaving the app.',
        placement: 'left',
      },
    ],
  },

  analysis: {
    pageKey: 'analysis',
    title: 'Recovery Analysis',
    steps: [
      {
        target: '[data-tour="analysis"]',
        title: 'Analysis Workspace',
        description: 'Open portfolio and agent recovery analytics anytime from the sidebar.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="analysis-header"]',
        title: 'Portfolio & Agent Analytics',
        description: 'Compare collection efficiency, contact rates, and disposition trends across campaigns.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="analysis-content"]',
        title: 'Interactive Charts & Breakdown',
        description: 'Review vintage recovery curves and agent productivity metrics.',
        placement: 'top',
      },
    ],
  },

  'search-ac': {
    pageKey: 'search-ac',
    title: 'Search by Account Number',
    steps: [
      {
        target: '[data-tour="search-ac"]',
        title: 'Search AC',
        description: 'Quickly locate any borrower by their primary Account Number.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="search-input"]',
        title: 'Instant Account Lookup',
        description: 'Type an Account Number and press Search to open the full-screen borrower workspace.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="search-results"]',
        title: 'Account Results',
        description: 'Click any row to view loan details, call logs, PTP history, and log a new disposition.',
        placement: 'top',
      },
    ],
  },

  'search-cr': {
    pageKey: 'search-cr',
    title: 'Search by CR Number',
    steps: [
      {
        target: '[data-tour="search-cr"]',
        title: 'Search CR',
        description: 'Look up customer relationships across linked loans using their CR Number.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="search-input"]',
        title: 'CR Lookup Bar',
        description: 'Enter a CR Number to retrieve all associated recovery accounts.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="search-results"]',
        title: 'Matched Accounts',
        description: 'Select an account to inspect its workflow checklist and call history.',
        placement: 'top',
      },
    ],
  },

  allocations: {
    pageKey: 'allocations',
    title: 'Account Allocations',
    steps: [
      {
        target: '[data-tour="allocations"]',
        title: 'Allocations Hub',
        description: 'Manage borrower assignments across tele-calling agents and field officers.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="allocations-filters"]',
        title: 'Filter & Bulk Select',
        description: 'Filter by portfolio or date limit and bulk-assign accounts to agents or FOS officers.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="allocations-table"]',
        title: 'Full-Screen Account Workspace',
        description: 'Click any account number to open the full-screen workspace with field checklist and PTP logging.',
        placement: 'top',
      },
    ],
  },

  'smart-rewards': {
    pageKey: 'smart-rewards',
    title: 'Smart Rewards',
    steps: [
      {
        target: '[data-tour="smart-rewards"]',
        title: 'Smart Rewards',
        description: 'Configure incentive rules and borrower reward triggers.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="module-create-btn"]',
        title: 'Create Reward Rule',
        description: 'Add a new Smart Rewards rule or workflow for your collection team.',
        placement: 'left',
      },
      {
        target: '[data-tour="module-list"]',
        title: 'Active Rules',
        description: 'Review, toggle, or remove existing Smart Rewards configurations.',
        placement: 'top',
      },
    ],
  },

  'smart-rmi': {
    pageKey: 'smart-rmi',
    title: 'SmartRMI',
    steps: [
      {
        target: '[data-tour="smart-rmi"]',
        title: 'SmartRMI',
        description: 'Manage Risk & Recovery Intelligence rules.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="module-create-btn"]',
        title: 'New SmartRMI Rule',
        description: 'Create automated risk scoring or prioritization rules.',
        placement: 'left',
      },
      {
        target: '[data-tour="module-list"]',
        title: 'Configured Rules',
        description: 'All saved SmartRMI rules persist across sessions.',
        placement: 'top',
      },
    ],
  },

  assessment: {
    pageKey: 'assessment',
    title: 'Assessment',
    steps: [
      {
        target: '[data-tour="assessment"]',
        title: 'Assessment',
        description: 'Evaluate borrower segment risk and recovery readiness.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="module-create-btn"]',
        title: 'New Assessment',
        description: 'Create an assessment rule for scoring accounts.',
        placement: 'left',
      },
      {
        target: '[data-tour="module-list"]',
        title: 'Saved Assessments',
        description: 'Inspect or manage active assessment templates.',
        placement: 'top',
      },
    ],
  },

  milestone: {
    pageKey: 'milestone',
    title: 'Milestone',
    steps: [
      {
        target: '[data-tour="milestone"]',
        title: 'Milestone',
        description: 'Track recovery targets and campaign milestones.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="module-create-btn"]',
        title: 'Add Milestone',
        description: 'Define target thresholds and owner accountability.',
        placement: 'left',
      },
      {
        target: '[data-tour="module-list"]',
        title: 'Milestone Tracker',
        description: 'Monitor saved milestones and update statuses anytime.',
        placement: 'top',
      },
    ],
  },

  'smart-obd': {
    pageKey: 'smart-obd',
    title: 'SmartOBD',
    steps: [
      {
        target: '[data-tour="smart-obd"]',
        title: 'SmartOBD',
        description: 'Launch automated outbound voice & IVR reminder campaigns.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="smart-obd-header"]',
        title: 'Campaign Controls',
        description: 'Create, schedule, and monitor outbound dialing campaigns.',
        placement: 'bottom',
      },
    ],
  },

  'portfolio-settings': {
    pageKey: 'portfolio-settings',
    title: 'Portfolio Settings & Excel Upload',
    steps: [
      {
        target: '[data-tour="portfolio-settings"]',
        title: 'Portfolio Settings',
        description: 'Configure DP codes, upload Excel/CSV portfolios, and manage allocation policies.',
        placement: 'right',
        isSidebarItem: true,
        roles: ['Super Admin', 'Agency Admin', 'Admin', 'Manager'],
      },
      {
        target: '[data-tour="portfolio-upload"]',
        title: 'Excel & Portfolio Onboarding',
        description: 'Use Create Portfolio or Excel to CSV Tool to map columns, validate mobile numbers, and import borrower rows cleanly.',
        placement: 'bottom',
        roles: ['Super Admin', 'Agency Admin', 'Admin', 'Manager'],
      },
    ],
  },

  'field-work': {
    pageKey: 'field-work',
    title: 'Field Work & Live FOS Tracking',
    steps: [
      {
        target: '[data-tour="field-work"]',
        title: 'Field Work',
        description: 'Track Field Officers (FOS) and visit routes on the live map.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="field-work-map"]',
        title: 'Interactive Field Map',
        description: 'Switch between Street, Clean Light, and Satellite map styles and inspect live FOS pins.',
        placement: 'left',
      },
    ],
  },

  tasks: {
    pageKey: 'tasks',
    title: 'Collection Tasks',
    steps: [
      {
        target: '[data-tour="tasks"]',
        title: 'Tasks',
        description: 'Organize follow-ups and operational action items.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="tasks-create"]',
        title: 'Quick Task Creation',
        description: 'Add a task, assign a team member, and switch between List and Kanban views.',
        placement: 'bottom',
      },
      {
        target: '[data-tour="tasks-board"]',
        title: 'Task Pipeline',
        description: 'All tasks persist automatically to the database across refreshes.',
        placement: 'top',
      },
    ],
  },

  payments: {
    pageKey: 'payments',
    title: 'Payments & Receipts',
    steps: [
      {
        target: '[data-tour="payments"]',
        title: 'Payments',
        description: 'Record and reconcile borrower collections.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="payments-content"]',
        title: 'Collection Ledger',
        description: 'Review UPI, NEFT, and cash receipts alongside account balances.',
        placement: 'top',
      },
    ],
  },

  'call-logs': {
    pageKey: 'call-logs',
    title: 'Call Logs & Recordings',
    steps: [
      {
        target: '[data-tour="call-logs"]',
        title: 'Call Logs',
        description: 'Audit every outbound and inbound call made through Solvance.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="call-logs-table"]',
        title: 'Sync & Play Recordings',
        description: 'Listen to VOBIZ call recordings, inspect durations, and check agent dispositions.',
        placement: 'top',
      },
    ],
  },

  'supervisor-board': {
    pageKey: 'supervisor-board',
    title: 'Supervisor Board',
    steps: [
      {
        target: '[data-tour="supervisor-board"]',
        title: 'Supervisor Board',
        description: 'Monitor live agent availability, active calls, and team SLA compliance.',
        placement: 'right',
        isSidebarItem: true,
        roles: ['Super Admin', 'Agency Admin', 'Admin', 'Manager'],
      },
      {
        target: '[data-tour="supervisor-content"]',
        title: 'Live Floor View',
        description: 'Spot agents on break, active calls, and intervene when needed.',
        placement: 'top',
        roles: ['Super Admin', 'Agency Admin', 'Admin', 'Manager'],
      },
    ],
  },

  reports: {
    pageKey: 'reports',
    title: 'Report Builder & Exports',
    steps: [
      {
        target: '[data-tour="reports"]',
        title: 'Reports',
        description: 'Generate calling, PTP, and recovery reports in CSV, XLSX, or PDF.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="reports-controls"]',
        title: 'Dataset & Export Formats',
        description: 'Choose Calling Report (Calls, Remarks & Recording) or PTP logs and export with one click.',
        placement: 'bottom',
      },
    ],
  },

  history: {
    pageKey: 'history',
    title: 'Audit & Activity History',
    steps: [
      {
        target: '[data-tour="history"]',
        title: 'History',
        description: 'Review chronological audit trails across accounts, allocations, and calls.',
        placement: 'right',
        isSidebarItem: true,
      },
      {
        target: '[data-tour="history-list"]',
        title: 'Event Timeline',
        description: 'Every system action is logged here for compliance and traceability.',
        placement: 'top',
      },
    ],
  },

  'my-employees': {
    pageKey: 'my-employees',
    title: 'My Employees & Seat Management',
    steps: [
      {
        target: '[data-tour="my-employees"]',
        title: 'My Employees',
        description: 'Manage your agency staff, roles, and DID assignments.',
        placement: 'right',
        isSidebarItem: true,
        roles: ['Agency Admin', 'Admin'],
      },
      {
        target: '[data-tour="employees-header"]',
        title: 'Add Team Members',
        description: 'Invite Agents, Field Officers, and Managers within your plan seat limit.',
        placement: 'bottom',
        roles: ['Agency Admin', 'Admin'],
      },
    ],
  },
};

export function resolvePageKey(pathname: string): string {
  if (pathname === '/' || pathname === '/dashboard/accounts') return 'dashboard';
  if (pathname.startsWith('/portfolio-settings')) return 'portfolio-settings';
  const slug = pathname.replace(/^\//, '').split('/')[0];
  return slug || 'dashboard';
}
