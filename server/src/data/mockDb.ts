import bcrypt from 'bcryptjs';
import {
  Account,
  AccountDocument,
  AccountNote,
  ActiveCallItem,
  ActivityFeedItem,
  Agency,
  AgencySubscription,
  AgentPerformance,
  AllocationHistoryEntry,
  AssignedNumber,
  CallLogEntry,
  CredentialAuditLog,
  DeviceItem,
  DispositionCode,
  DpCodeMetric,
  FosOfficer,
  HistoryEvent,
  ModuleItem,
  NotificationItem,
  PaymentRecord,
  PortfolioConfig,
  PtpRecord,
  Role,
  ScreenShareItem,
  SubscriptionPlan,
  TaskItem,
  User,
} from '../types.ts';
import {
  generateDefaultAgencySubscriptions,
  generateDefaultSubscriptionPlans,
} from './seedGenerator.ts';

function createRng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const rng = createRng(42091);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
const randInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;

const SOURCES = ['In-House Dialer', 'Field App', 'Web Portal', 'WhatsApp Bot', 'Partner API'];
const CAMPAIGNS = ['Q4-Prime-Recovery', 'Auto-Loan-90+', 'CreditCard-Early', 'SME-WorkingCap', 'Personal-XSell'];
const GROUPS = ['North-A', 'West-B', 'South-C', 'East-D', 'Enterprise'];
const BUCKETS = ['B0 (1-30)', 'B1 (31-60)', 'B2 (61-90)', 'B3 (91-120)', 'B4 (120+)'];
const TCLS = ['TCL-Tier1', 'TCL-Tier2', 'TCL-VIP', 'TCL-Standard'];
const VINTAGES = ['0-3M', '3-6M', '6-12M', '12-24M', '24M+'];
const CITIES = ['Mumbai', 'Delhi', 'Bengaluru', 'Hyderabad', 'Pune', 'Chennai', 'Ahmedabad'];

const FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Kiara', 'Myra', 'Pari', 'Ira', 'Meera', 'Riya',
  'Kabir', 'Rohan', 'Vikram', 'Neha', 'Pooja', 'Siddharth', 'Karan', 'Nikhil', 'Sneha', 'Tanvi',
];
const LAST_NAMES = [
  'Sharma', 'Verma', 'Mehta', 'Patel', 'Reddy', 'Nair', 'Kulkarni', 'Iyer', 'Gupta', 'Joshi',
  'Malhotra', 'Kapoor', 'Bhatia', 'Desai', 'Chauhan', 'Rao', 'Menon', 'Sinha', 'Das', 'Pillai',
];

const passwordHash = bcrypt.hashSync('Demo@12345', 8);

const nowIso = new Date().toISOString();

const seededAgencies: Agency[] = [
  {
    id: 'ag-1',
    agencyName: 'Apex Recovery Solutions Pvt Ltd',
    registrationNumber: 'CIN-U74999MH2021PTC1001',
    contactEmail: 'ops@apexrecovery.in',
    contactPhone: '+918064272029',
    maxSeats: 10,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'ag-2',
    agencyName: 'Zenith Debt Management LLP',
    registrationNumber: 'LLPIN-AAZ-4492',
    contactEmail: 'contact@zenithdebt.in',
    contactPhone: '+918064272031',
    maxSeats: 5,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const seededUsers: User[] = [
  {
    id: 'usr-0',
    agencyId: null,
    name: 'Super Admin',
    email: 'superadmin@demo.com',
    passwordHash,
    role: 'Super Admin',
    status: 'Available',
    team: 'Platform HQ',
    assignedMobileNumber: '+918064272029',
    avatarInitials: 'SA',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
  },
  {
    id: 'usr-1',
    agencyId: 'ag-1',
    name: 'Aarav Mehta',
    email: 'admin@demo.com',
    passwordHash,
    role: 'Agency Admin',
    status: 'Available',
    team: 'Operations HQ',
    personalMobile: '+919820110001',
    address: '402, Trade Tower, BKC, Mumbai',
    assignedMobileNumber: '+918064272029',
    avatarInitials: 'AM',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
  },
  {
    id: 'usr-2',
    agencyId: 'ag-1',
    name: 'Priya Sharma',
    email: 'manager@demo.com',
    passwordHash,
    role: 'Manager',
    status: 'Available',
    team: 'West-B',
    personalMobile: '+919820110002',
    address: '18, Link Road, Andheri West, Mumbai',
    avatarInitials: 'PS',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
  },
  {
    id: 'usr-3',
    agencyId: 'ag-1',
    name: 'Rohan Verma',
    email: 'agent@demo.com',
    passwordHash,
    role: 'Employee',
    status: 'Available',
    team: 'North-A',
    personalMobile: '+919820110003',
    address: '214, Sector 18, Gurugram',
    assignedMobileNumber: '+918064272030',
    avatarInitials: 'RV',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 8).toISOString(),
  },
  {
    id: 'usr-4',
    agencyId: 'ag-1',
    name: 'Vikram Singh',
    email: 'fos@demo.com',
    passwordHash,
    role: 'FOS',
    status: 'Available',
    team: 'Field Ops',
    personalMobile: '+919820110004',
    address: '77, MG Road, Pune',
    avatarInitials: 'VS',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 25).toISOString(),
  },
  {
    id: 'usr-5',
    agencyId: 'ag-2',
    name: 'Neha Kulkarni',
    email: 'zenith.admin@demo.com',
    passwordHash,
    role: 'Agency Admin',
    status: 'Available',
    team: 'South-C',
    personalMobile: '+919820110005',
    address: '91, Indiranagar 100ft Rd, Bengaluru',
    assignedMobileNumber: '+918064272031',
    avatarInitials: 'NK',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
  },
  {
    id: 'usr-6',
    agencyId: 'ag-2',
    name: 'Siddharth Rao',
    email: 'siddharth.r@zenithdebt.in',
    passwordHash,
    role: 'Employee',
    status: 'Available',
    team: 'East-D',
    personalMobile: '+919820110006',
    address: '12, Park Street, Kolkata',
    assignedMobileNumber: '+918064272032',
    avatarInitials: 'SR',
    active: true,
    lastLogin: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
  },
];

const seededAssignedNumbers: AssignedNumber[] = [
  {
    id: 'num-1',
    phoneNumber: '+918064272029',
    agencyId: 'ag-1',
    assignedUserId: 'usr-1',
    status: 'active',
    assignedBy: 'usr-0',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'num-2',
    phoneNumber: '+918064272030',
    agencyId: 'ag-1',
    assignedUserId: 'usr-3',
    status: 'active',
    assignedBy: 'usr-0',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'num-3',
    phoneNumber: '+918064272031',
    agencyId: 'ag-2',
    assignedUserId: 'usr-5',
    status: 'active',
    assignedBy: 'usr-0',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'num-4',
    phoneNumber: '+918064272032',
    agencyId: 'ag-2',
    assignedUserId: 'usr-6',
    status: 'active',
    assignedBy: 'usr-0',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'num-5',
    phoneNumber: '+918064272033',
    agencyId: 'ag-1',
    assignedUserId: null,
    status: 'unassigned',
    assignedBy: 'usr-0',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const seededAgents: AgentPerformance[] = Array.from({ length: 20 }, (_, i) => {
  const name = `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 3) % LAST_NAMES.length]}`;
  const statuses: Array<'Available' | 'Break' | 'Offline'> = ['Available', 'Available', 'Available', 'Break', 'Offline'];
  const ptpCount = randInt(12, 48);
  const callsHandled = randInt(55, 160);
  return {
    id: `agt-${String(i + 1).padStart(2, '0')}`,
    name,
    team: GROUPS[i % GROUPS.length],
    status: statuses[i % statuses.length],
    callsHandled,
    ptpCount,
    cbkCount: randInt(5, 24),
    collectedAmount: randInt(85000, 540000),
    conversionRate: Number(((ptpCount / callsHandled) * 100).toFixed(1)),
    avgHandleTimeSec: randInt(135, 340),
  };
});

const fosBaseCoords = [
  { zone: 'Mumbai South', lat: 19.0176, lng: 72.8562 },
  { zone: 'Andheri West', lat: 19.1197, lng: 72.8464 },
  { zone: 'Thane Central', lat: 19.2183, lng: 72.9781 },
  { zone: 'Navi Mumbai', lat: 19.033, lng: 73.0297 },
  { zone: 'Bandra Kurla', lat: 19.0653, lng: 72.8679 },
];

const seededFos: FosOfficer[] = fosBaseCoords.map((coord, idx) => ({
  id: `fos-${idx + 1}`,
  name: ['Vikram Singh', 'Rajesh Nair', 'Manoj Tiwari', 'Deepak Joshi', 'Amitabh Das'][idx],
  phone: `+91 9820${randInt(100000, 999999)}`,
  zone: coord.zone,
  status: (['On Route', 'At Customer', 'On Route', 'Available', 'At Customer'] as const)[idx],
  lat: coord.lat,
  lng: coord.lng,
  assignedAccounts: randInt(18, 36),
  visitedToday: randInt(6, 19),
  collectedToday: randInt(42000, 185000),
  lastPing: new Date(Date.now() - randInt(1, 9) * 60000).toISOString(),
  batteryPct: randInt(48, 96),
}));

const DISPOSITIONS: DispositionCode[] = ['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'];
const DP_CODE_LABELS: Record<DispositionCode, string> = {
  PTP: 'Promise to Pay',
  CBK: 'Callback Scheduled',
  BPTP: 'Broken PTP',
  LPTP: 'Late PTP',
  PAID: 'Paid / Settled',
  NC: 'No Contact',
  RNR: 'Ringing No Response',
  DISP: 'Disputed',
};

const todayPrefix = new Date().toISOString().slice(0, 10);

const seededAccounts: Account[] = Array.from({ length: 220 }, (_, i) => {
  const agent = seededAgents[i % seededAgents.length];
  const fos = seededFos[i % seededFos.length];
  const disposition = DISPOSITIONS[Math.floor(rng() * DISPOSITIONS.length)];
  const principalAmount = randInt(15000, 450000);
  const overdueAmount = Math.round(principalAmount * (0.2 + rng() * 0.65));
  const daysAgo = i < 90 ? 0 : randInt(1, 29);
  const lastContactedAt =
    daysAgo === 0
      ? `${todayPrefix}T${String(randInt(8, 16)).padStart(2, '0')}:${String(randInt(10, 55)).padStart(2, '0')}:00.000Z`
      : new Date(Date.now() - daysAgo * 86400000 - randInt(0, 3600000 * 6)).toISOString();
  const nextFollowUpAt = new Date(Date.now() + randInt(1, 7) * 86400000).toISOString();
  const fn = FIRST_NAMES[randInt(0, FIRST_NAMES.length - 1)];
  const ln = LAST_NAMES[randInt(0, LAST_NAMES.length - 1)];
  const city = pick(CITIES);

  return {
    id: `acc-${String(i + 1).padStart(4, '0')}`,
    accountNumber: `AC-${20260000 + i + 1}`,
    customerName: `${fn} ${ln}`,
    crNumber: `CR-${900100 + i + 1}`,
    phone: `+91 9${randInt(100000000, 999999999)}`,
    altPhone: `+91 8${randInt(100000000, 999999999)}`,
    email: `${fn.toLowerCase()}.${ln.toLowerCase()}${i}@example.com`,
    address: `${randInt(12, 480)}, Sector ${randInt(1, 28)}, ${city}`,
    city,
    source: pick(SOURCES),
    campaign: pick(CAMPAIGNS),
    group: pick(GROUPS),
    bucket: pick(BUCKETS),
    tcl: pick(TCLS),
    fosId: fos.id,
    fosName: fos.name,
    agentId: agent.id,
    agentName: agent.name,
    principalAmount,
    overdueAmount,
    ptpAmount: disposition === 'PTP' || disposition === 'LPTP' ? Math.round(overdueAmount * 0.75) : 0,
    dpd: randInt(5, 165),
    disposition,
    dpCode: `${disposition}-${randInt(1, 3)}`,
    vintage: pick(VINTAGES),
    lastContactedAt,
    nextFollowUpAt,
    status: disposition === 'PAID' ? 'Settled' : disposition === 'DISP' ? 'Escalated' : 'Active',
  };
});

const seededNotes: AccountNote[] = seededAccounts.slice(0, 60).map((acc, i) => ({
  id: `note-${i + 1}`,
  accountId: acc.id,
  author: acc.agentName,
  content: `Customer requested UPI payment link for ${acc.bucket} overdue clearance.`,
  createdAt: acc.lastContactedAt,
}));

const seededCallLogs: CallLogEntry[] = seededAccounts.slice(0, 80).map((acc, i) => ({
  id: `call-${i + 1}`,
  accountId: acc.id,
  agentName: acc.agentName,
  disposition: acc.disposition,
  durationSec: randInt(75, 320),
  notes: `Connected on primary number. Outcome: ${acc.disposition}.`,
  calledAt: acc.lastContactedAt,
}));

const seededPtpHistory: PtpRecord[] = seededAccounts
  .filter((a) => ['PTP', 'CBK', 'BPTP', 'LPTP'].includes(a.disposition))
  .map((acc, i) => ({
    id: `ptp-${i + 1}`,
    accountId: acc.id,
    type: acc.disposition === 'CBK' ? 'CBK' : 'PTP',
    amount: acc.ptpAmount || Math.round(acc.overdueAmount * 0.5),
    promisedDate: acc.nextFollowUpAt.slice(0, 10),
    mode: pick(['UPI', 'NEFT', 'Card', 'Cash']),
    status: acc.disposition === 'BPTP' ? 'Broken' : 'Open',
    createdBy: acc.agentName,
    createdAt: acc.lastContactedAt,
  }));

const seededAllocations: AllocationHistoryEntry[] = seededAccounts.slice(0, 100).map((acc, i) => ({
  id: `alloc-${i + 1}`,
  accountId: acc.id,
  assignedTo: acc.agentName,
  role: 'Agent',
  assignedBy: 'Priya Sharma',
  assignedAt: new Date(Date.now() - randInt(1, 15) * 86400000).toISOString(),
}));

const seededDocuments: AccountDocument[] = seededAccounts.slice(0, 50).map((acc, i) => ({
  id: `doc-${i + 1}`,
  accountId: acc.id,
  name: i % 2 === 0 ? `Loan_Agreement_${acc.accountNumber}.pdf` : `KYC_Verification_${acc.crNumber}.pdf`,
  type: 'PDF',
  uploadedAt: new Date(Date.now() - randInt(5, 60) * 86400000).toISOString().slice(0, 10),
  size: `${randInt(180, 920)} KB`,
}));

const seededTasks: TaskItem[] = Array.from({ length: 24 }, (_, i) => {
  const cols: TaskItem['column'][] = ['todo', 'in_progress', 'review', 'done'];
  const priorities: TaskItem['priority'][] = ['Low', 'Medium', 'High', 'Urgent'];
  const acc = seededAccounts[i * 4];
  return {
    id: `tsk-${i + 1}`,
    title: [
      `Follow up PTP commitment (${acc.accountNumber})`,
      `Verify UTR payment proof for ${acc.customerName}`,
      `Escalate BPTP account to field visit`,
      `Schedule supervisor callback on ${acc.crNumber}`,
      `Update skip-trace address for ${acc.customerName}`,
      `Send settlement waiver approval`,
    ][i % 6],
    description: `Bucket ${acc.bucket} • Overdue ₹${acc.overdueAmount.toLocaleString('en-IN')} • Campaign ${acc.campaign}`,
    column: cols[i % cols.length],
    priority: priorities[i % priorities.length],
    assignee: seededAgents[i % seededAgents.length].name,
    accountNumber: acc.accountNumber,
    dueDate: new Date(Date.now() + randInt(-2, 6) * 86400000).toISOString().slice(0, 10),
    tags: [acc.bucket.split(' ')[0], acc.disposition],
  };
});

const seededPayments: PaymentRecord[] = Array.from({ length: 40 }, (_, i) => {
  const acc = seededAccounts[i * 3];
  const modes: PaymentRecord['mode'][] = ['UPI', 'NEFT', 'Card', 'Cash', 'Cheque'];
  const statuses: PaymentRecord['status'][] = ['Cleared', 'Cleared', 'Cleared', 'Pending', 'Processing', 'Bounced'];
  return {
    id: `pay-${i + 1}`,
    receiptNo: `RCPT-${55000 + i + 1}`,
    accountNumber: acc.accountNumber,
    customerName: acc.customerName,
    amount: randInt(3500, 85000),
    mode: modes[i % modes.length],
    status: statuses[i % statuses.length],
    collectedBy: i % 3 === 0 ? acc.fosName : acc.agentName,
    paidAt: new Date(Date.now() - randInt(0, 14) * 86400000 - randInt(0, 36000000)).toISOString(),
    campaign: acc.campaign,
  };
});

const seededHistory: HistoryEvent[] = Array.from({ length: 45 }, (_, i) => {
  const acc = seededAccounts[i * 2];
  const types: HistoryEvent['type'][] = ['Call', 'PTP', 'Payment', 'FOS Visit', 'SMS/OBD', 'Allocation', 'Escalation'];
  const type = types[i % types.length];
  const roles: Role[] = ['Agent', 'Agent', 'FOS', 'Manager', 'Admin'];
  return {
    id: `his-${i + 1}`,
    accountNumber: acc.accountNumber,
    customerName: acc.customerName,
    actor: type === 'FOS Visit' ? acc.fosName : acc.agentName,
    actorRole: roles[i % roles.length],
    type,
    summary: `${type} logged for ${acc.customerName} (${acc.accountNumber}) — Disposition ${acc.disposition}`,
    timestamp: new Date(Date.now() - i * 1000 * 60 * 27).toISOString(),
    metadata: { bucket: acc.bucket, overdue: acc.overdueAmount },
  };
});

const seededNotifications: NotificationItem[] = [
  { id: 'ntf-1', title: 'High-Value PTP Due Today', message: 'AC-20260001 has a ₹48,000 PTP due by 17:00.', accountNumber: 'AC-20260001', severity: 'warning', read: false, createdAt: new Date(Date.now() - 120000).toISOString() },
  { id: 'ntf-2', title: 'Broken PTP Escalation', message: 'AC-20260004 missed yesterday’s commitment.', accountNumber: 'AC-20260004', severity: 'danger', read: false, createdAt: new Date(Date.now() - 480000).toISOString() },
  { id: 'ntf-3', title: 'Payment Cleared', message: 'UPI payment ₹24,500 cleared on AC-20260007.', accountNumber: 'AC-20260007', severity: 'success', read: false, createdAt: new Date(Date.now() - 900000).toISOString() },
  { id: 'ntf-4', title: 'FOS Check-in Alert', message: 'Vikram Singh checked in at Mumbai South zone.', accountNumber: 'AC-20260010', severity: 'info', read: false, createdAt: new Date(Date.now() - 1500000).toISOString() },
  { id: 'ntf-5', title: 'Callback Reminder', message: 'Customer requested callback at 14:30 on AC-20260012.', accountNumber: 'AC-20260012', severity: 'info', read: false, createdAt: new Date(Date.now() - 2400000).toISOString() },
];

const seededActiveCalls: ActiveCallItem[] = Array.from({ length: 6 }, (_, i) => ({
  id: `acall-${i + 1}`,
  agentName: seededAgents[i].name,
  accountNumber: seededAccounts[i].accountNumber,
  customerName: seededAccounts[i].customerName,
  durationSec: randInt(42, 260),
  direction: i % 4 === 0 ? 'Inbound' : 'Outbound',
  status: i === 2 ? 'On Hold' : 'Connected',
}));

const seededDevices: DeviceItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `dev-${i + 1}`,
  label: i < 5 ? `WebRTC-Desk-${101 + i}` : `FOS-Android-${201 + i}`,
  type: i < 5 ? 'Softphone' : 'FOS Handheld',
  owner: i < 5 ? seededAgents[i].name : seededFos[i - 5].name,
  status: i === 6 ? 'Degraded' : 'Online',
  latencyMs: i === 6 ? 185 : randInt(18, 48),
}));

const seededScreenShares: ScreenShareItem[] = [
  { id: 'ss-1', agentName: seededAgents[0].name, supervisorName: 'Priya Sharma', accountNumber: seededAccounts[0].accountNumber, startedAt: new Date(Date.now() - 320000).toISOString() },
  { id: 'ss-2', agentName: seededAgents[1].name, supervisorName: 'Aarav Mehta', accountNumber: seededAccounts[3].accountNumber, startedAt: new Date(Date.now() - 180000).toISOString() },
];

const seededModules: Record<string, ModuleItem[]> = {
  'smart-rewards': [
    { id: 'sr-1', name: 'Zero-BPTP Streak Bonus', category: 'Agent Incentive', status: 'Active', owner: 'Priya Sharma', metricLabel: 'Qualifying Agents', metricValue: '14 / 20', updatedAt: '2026-12-04', description: 'Rewards agents maintaining <5% broken PTP rate across weekly buckets.' },
    { id: 'sr-2', name: 'Early Bird Collection Tier', category: 'Customer Offer', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Redeemed', metricValue: '128 accounts', updatedAt: '2026-12-03', description: '2% fee waiver on full overdue settlement within 48 hours of PTP.' },
    { id: 'sr-3', name: 'FOS Field Sprint Q4', category: 'Field Incentive', status: 'Paused', owner: 'Vikram Singh', metricLabel: 'Target Pool', metricValue: '₹2,50,000', updatedAt: '2026-12-01', description: 'Spot visit conversion bonus for 90+ DPD accounts.' },
  ],
  'smart-rmi': [
    { id: 'rmi-1', name: 'WhatsApp Payment Link Flow', category: 'Omnichannel', status: 'Active', owner: 'Neha Kulkarni', metricLabel: 'CTR', metricValue: '34.8%', updatedAt: '2026-12-04', description: 'Automated UPI intent link sent immediately after PTP confirmation.' },
    { id: 'rmi-2', name: 'Interactive Voice Reminder', category: 'IVR', status: 'Active', owner: 'Priya Sharma', metricLabel: 'Connect Rate', metricValue: '61.2%', updatedAt: '2026-12-03', description: 'Pre-due reminder call 24h before scheduled PTP date.' },
    { id: 'rmi-3', name: 'SMS Bilingual Nudge', category: 'SMS', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Delivered', metricValue: '4,820', updatedAt: '2026-12-02', description: 'Regional language payment reminder for B1/B2 buckets.' },
  ],
  assessment: [
    { id: 'asm-1', name: 'Q4 Compliance & Call QA', category: 'Quality Audit', status: 'Active', owner: 'Priya Sharma', metricLabel: 'Avg QA Score', metricValue: '92.4%', updatedAt: '2026-12-04', description: 'Mandatory script adherence, empathy, and regulatory disclosure checks.' },
    { id: 'asm-2', name: 'DPD Escalation Readiness', category: 'Risk Review', status: 'Completed', owner: 'Aarav Mehta', metricLabel: 'Audited', metricValue: '220 accounts', updatedAt: '2026-12-02', description: 'Pre-legal verification checklist for 120+ DPD portfolio.' },
  ],
  milestone: [
    { id: 'ms-1', name: 'December ₹1.5 Cr Recovery', category: 'Monthly Target', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Progress', metricValue: '74.2%', updatedAt: '2026-12-04', description: 'Combined tele-calling + field recovery target for December.' },
    { id: 'ms-2', name: '95% Contactability in B0', category: 'SLA', status: 'Active', owner: 'Neha Kulkarni', metricLabel: 'Current', metricValue: '91.8%', updatedAt: '2026-12-04', description: 'First-attempt contactability SLA for 1-30 DPD bucket.' },
  ],
  'smart-obd': [
    { id: 'obd-1', name: 'Morning PTP Reminder Blast', category: 'Voice Broadcast', status: 'Active', owner: 'Rohan Verma', metricLabel: 'Answered', metricValue: '1,420 / 2,100', updatedAt: '2026-12-04', description: 'Automated outbound dialer campaign for today’s due PTPs.' },
    { id: 'obd-2', name: 'Broken PTP Re-engagement', category: 'Recovery OBD', status: 'Draft', owner: 'Priya Sharma', metricLabel: 'Queued', metricValue: '640 accounts', updatedAt: '2026-12-03', description: 'Press-1 to connect directly to assigned relationship manager.' },
  ],
  'portfolio-settings': [
    { id: 'ps-1', name: 'Prime Retail Auto Loans', category: 'Portfolio Config', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Accounts', metricValue: '84', updatedAt: '2026-12-04', description: 'Grace period 3 days, max settlement discount 10%.' },
    { id: 'ps-2', name: 'Credit Card Early Bucket', category: 'Portfolio Config', status: 'Active', owner: 'Priya Sharma', metricLabel: 'Accounts', metricValue: '68', updatedAt: '2026-12-03', description: 'Auto-dialer priority high, SMS + WhatsApp enabled.' },
  ],
  'auto-allocation': [
    { id: 'aa-1', name: 'Round-Robin B0/B1 Balancing', category: 'Allocation Rule', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Max Load', metricValue: '25 accts/agent', updatedAt: '2026-12-04', description: 'Distributes fresh B0/B1 accounts evenly among Available agents.' },
    { id: 'aa-2', name: 'Geo-Fence FOS Pin Assignment', category: 'Field Rule', status: 'Active', owner: 'Vikram Singh', metricLabel: 'Radius', metricValue: '12 km', updatedAt: '2026-12-04', description: 'Assigns B3/B4 field visits to nearest active FOS officer.' },
  ],
};

const FLOW_COLORS = ['#EA580C', '#0284C7', '#0F766E', '#A16207', '#7C3AED', '#DB2777', '#16A34A', '#64748B'];

export function createDefaultPortfolios(): PortfolioConfig[] {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDays = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  return [
    {
      id: 'pf-1',
      name: 'Q4 Prime Recovery',
      code: 'Q4-Prime-Recovery',
      productType: 'Personal Loan',
      bucket: 'B1 (31-60)',
      minOverdueAmount: 5000,
      maxOverdueAmount: 500000,
      minLoanAmount: 25000,
      maxLoanAmount: 2500000,
      allocationFrom: today,
      allocationTo: thirtyDays,
      status: 'Active',
      createdBy: 'Aarav Mehta',
      createdAt: today,
      updatedAt: today,
    },
    {
      id: 'pf-2',
      name: 'Auto Loan 90+',
      code: 'Auto-Loan-90+',
      productType: 'Auto Loan',
      bucket: 'B3 (91-120)',
      minOverdueAmount: 15000,
      maxOverdueAmount: 1000000,
      minLoanAmount: 100000,
      maxLoanAmount: 3500000,
      allocationFrom: today,
      allocationTo: thirtyDays,
      status: 'Active',
      createdBy: 'Priya Sharma',
      createdAt: today,
      updatedAt: today,
    },
    {
      id: 'pf-3',
      name: 'Credit Card Early',
      code: 'CreditCard-Early',
      productType: 'Credit Card',
      bucket: 'B0 (1-30)',
      minOverdueAmount: 2000,
      maxOverdueAmount: 250000,
      minLoanAmount: 10000,
      maxLoanAmount: 800000,
      allocationFrom: today,
      allocationTo: thirtyDays,
      status: 'Active',
      createdBy: 'Priya Sharma',
      createdAt: today,
      updatedAt: today,
    },
    {
      id: 'pf-4',
      name: 'SME Working Capital',
      code: 'SME-WorkingCap',
      productType: 'SME',
      bucket: 'B2 (61-90)',
      minOverdueAmount: 25000,
      maxOverdueAmount: 2500000,
      minLoanAmount: 200000,
      maxLoanAmount: 10000000,
      allocationFrom: today,
      allocationTo: thirtyDays,
      status: 'Active',
      createdBy: 'Aarav Mehta',
      createdAt: today,
      updatedAt: today,
    },
    {
      id: 'pf-5',
      name: 'Personal X-Sell Recovery',
      code: 'Personal-XSell',
      productType: 'Personal Loan',
      bucket: 'B1 (31-60)',
      minOverdueAmount: 5000,
      maxOverdueAmount: 600000,
      minLoanAmount: 30000,
      maxLoanAmount: 1500000,
      allocationFrom: today,
      allocationTo: thirtyDays,
      status: 'Active',
      createdBy: 'Neha Kulkarni',
      createdAt: today,
      updatedAt: today,
    },
  ];
}

export const mockDb = {
  agencies: seededAgencies,
  assignedNumbers: seededAssignedNumbers,
  subscriptionPlans: generateDefaultSubscriptionPlans() as SubscriptionPlan[],
  agencySubscriptions: generateDefaultAgencySubscriptions() as AgencySubscription[],
  credentialAuditLogs: [] as CredentialAuditLog[],
  users: seededUsers,
  agents: seededAgents,
  fos: seededFos,
  accounts: seededAccounts,
  portfolios: createDefaultPortfolios(),
  notes: seededNotes,
  callLogs: seededCallLogs,
  ptpHistory: seededPtpHistory,
  allocations: seededAllocations,
  documents: seededDocuments,
  tasks: seededTasks,
  payments: seededPayments,
  history: seededHistory,
  modules: seededModules,
  notifications: seededNotifications,
  activeCalls: seededActiveCalls,
  devices: seededDevices,
  screenShares: seededScreenShares,
  liveActivity: seededHistory.slice(0, 10).map((h, i) => ({
    id: `act-${i + 1}`,
    type: (['PTP', 'CBK', 'PAYMENT', 'FOS', 'BPTP', 'LPTP'] as const)[i % 6],
    message: h.summary,
    agentName: h.actor,
    accountNumber: h.accountNumber,
    amount: randInt(4000, 45000),
    timestamp: h.timestamp,
  })) as ActivityFeedItem[],
  getBadgeCounts(agencyId?: string | null) {
    const matchAgency = (item: { agencyId?: string | null }) =>
      !agencyId ? true : (item.agencyId || 'ag-1') === agencyId;
    return {
      calls: this.activeCalls.filter(matchAgency).length,
      devices: this.devices.filter((d) => d.status === 'Online' && matchAgency(d)).length,
      screenShare: this.screenShares.filter(matchAgency).length,
      notifications: this.notifications.filter((n) => !n.read && matchAgency(n)).length,
    };
  },
  getFilterOptions() {
    return {
      sources: SOURCES,
      campaigns: CAMPAIGNS,
      groups: GROUPS,
      buckets: BUCKETS,
      tcls: TCLS,
      fos: seededFos.map((f) => f.name),
    };
  },
  computeDpFlows(accounts: Account[]): DpCodeMetric[] {
    const total = accounts.length || 1;
    return DISPOSITIONS.map((code, idx) => {
      const matching = accounts.filter((a) => a.disposition === code);
      const amount = matching.reduce((sum, a) => sum + a.overdueAmount, 0);
      return {
        code,
        label: DP_CODE_LABELS[code],
        count: matching.length,
        amount,
        percentage: Number(((matching.length / total) * 100).toFixed(1)),
        color: FLOW_COLORS[idx % FLOW_COLORS.length],
      };
    });
  },
  computeDpVintage(accounts: Account[]): DpCodeMetric[] {
    const total = accounts.length || 1;
    return VINTAGES.map((vintage, idx) => {
      const matching = accounts.filter((a) => a.vintage === vintage);
      const amount = matching.reduce((sum, a) => sum + a.overdueAmount, 0);
      return {
        code: vintage,
        label: `Vintage ${vintage}`,
        count: matching.length,
        amount,
        percentage: Number(((matching.length / total) * 100).toFixed(1)),
        color: FLOW_COLORS[idx % FLOW_COLORS.length],
      };
    });
  },
};
