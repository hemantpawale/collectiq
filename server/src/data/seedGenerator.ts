import bcrypt from 'bcryptjs';
import {
  Account,
  AccountDocument,
  AccountNote,
  ActivityFeedItem,
  Agency,
  AgencySubscription,
  AgentPerformance,
  AllocationHistoryEntry,
  AssignedNumber,
  CallLogEntry,
  DispositionCode,
  FosOfficer,
  HistoryEvent,
  ModuleItem,
  NotificationItem,
  PaymentRecord,
  PtpRecord,
  Role,
  SubscriptionPlan,
  TaskItem,
  User,
} from '../types.ts';
import { maskPhoneNumber, normalizeToE164 } from '../telephony/phone.ts';
import { TelephonyCallRecord } from '../telephony/types.ts';

function createRng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const PORTFOLIOS = ['Retail Auto', 'Personal Prime', 'Credit Card', 'SME WorkingCap', 'Home Equity'];
const SOURCES = ['In-House Dialer', 'Field App', 'Web Portal', 'WhatsApp Bot', 'Partner API'];
const CAMPAIGNS = ['Q4-Prime-Recovery', 'Auto-Loan-90+', 'CreditCard-Early', 'SME-WorkingCap', 'Personal-XSell'];
const GROUPS = ['North-A', 'West-B', 'South-C', 'East-D', 'Enterprise'];
const BUCKET_DEFS = [
  { label: 'B0 (1-30)', minDpd: 1, maxDpd: 30 },
  { label: 'B1 (31-60)', minDpd: 31, maxDpd: 60 },
  { label: 'B2 (61-90)', minDpd: 61, maxDpd: 90 },
  { label: 'B3 (91-120)', minDpd: 91, maxDpd: 120 },
  { label: 'B4 (120+)', minDpd: 121, maxDpd: 180 },
];
const TCLS = ['TCL-Tier1', 'TCL-Tier2', 'TCL-Tier3', 'TCL-Tier4', 'TCL-VIP'];
const VINTAGES = ['0-3M', '3-6M', '6-12M', '12-24M', '24M+'];
const CITIES = ['Mumbai', 'Delhi', 'Bengaluru', 'Hyderabad', 'Pune', 'Chennai', 'Ahmedabad', 'Jaipur'];
const DISPOSITIONS: DispositionCode[] = ['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'];

const FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Kiara', 'Myra', 'Pari', 'Ira', 'Meera', 'Riya',
  'Kabir', 'Rohan', 'Vikram', 'Neha', 'Pooja', 'Siddharth', 'Karan', 'Nikhil', 'Sneha', 'Tanvi',
];
const LAST_NAMES = [
  'Sharma', 'Verma', 'Mehta', 'Patel', 'Reddy', 'Nair', 'Kulkarni', 'Iyer', 'Gupta', 'Joshi',
  'Malhotra', 'Kapoor', 'Bhatia', 'Desai', 'Chauhan', 'Rao', 'Menon', 'Sinha', 'Das', 'Pillai',
];

export function generateDefaultAgencies(): Agency[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'ag-1',
      agencyName: 'Apex Recovery Solutions Pvt Ltd',
      registrationNumber: 'CIN-U74999MH2021PTC1001',
      contactEmail: 'ops@apexrecovery.in',
      contactPhone: '+918064272029',
      maxSeats: 10,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ag-2',
      agencyName: 'Zenith Debt Management LLP',
      registrationNumber: 'LLPIN-AAZ-4492',
      contactEmail: 'contact@zenithdebt.in',
      contactPhone: '+918064272031',
      maxSeats: 5,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ag-test',
      agencyName: 'Test Recovery Agency',
      registrationNumber: 'REG-TEST-2026',
      contactEmail: 'admin@testrecovery.in',
      contactPhone: '+918064272039',
      maxSeats: 5,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function generateDefaultSubscriptionPlans(): SubscriptionPlan[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'plan-starter',
      planName: 'Starter',
      description: 'Ideal for boutique recovery agencies (up to 5 staff seats)',
      monthlyPrice: 2999,
      annualPrice: 29990,
      maxEmployeeSeats: 5,
      includedCallingDids: 2,
      includedVoiceCredits: 1000,
      overageRatePerMin: 0.6,
      featuresJson: ['Softphone Calling', 'Call Recordings & Playback', 'CSV/Excel Reports'],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'plan-growth',
      planName: 'Growth',
      description: 'Built for scaling regional collection teams (up to 20 seats)',
      monthlyPrice: 6999,
      annualPrice: 69990,
      maxEmployeeSeats: 20,
      includedCallingDids: 8,
      includedVoiceCredits: 3500,
      overageRatePerMin: 0.45,
      featuresJson: [
        'Softphone Calling',
        'Call Recordings & Playback',
        'CSV/Excel Reports',
        'Field Work & Auto Allocation',
      ],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'plan-enterprise',
      planName: 'Enterprise',
      description: 'Full-scale multi-branch recovery operations (up to 50 seats)',
      monthlyPrice: 14999,
      annualPrice: 149990,
      maxEmployeeSeats: 50,
      includedCallingDids: 25,
      includedVoiceCredits: 10000,
      overageRatePerMin: 0.35,
      featuresJson: [
        'Softphone Calling',
        'Call Recordings & Playback',
        'CSV/Excel Reports',
        'Field Work & Auto Allocation',
        'Priority Support',
      ],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function generateDefaultAgencySubscriptions(): AgencySubscription[] {
  const now = new Date();
  const startDate = now.toISOString().slice(0, 10);
  const endDate = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10);
  const nowIso = now.toISOString();
  return [
    {
      id: 'sub-ag-1',
      agencyId: 'ag-1',
      planId: 'plan-growth',
      billingCycle: 'monthly',
      customPrice: 6999,
      customMaxSeats: 20,
      startDate,
      endDate,
      creditsAllocated: 3500,
      creditsUsed: 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: 'usr-0',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'sub-ag-2',
      agencyId: 'ag-2',
      planId: 'plan-starter',
      billingCycle: 'monthly',
      customPrice: 2999,
      customMaxSeats: 5,
      startDate,
      endDate,
      creditsAllocated: 1000,
      creditsUsed: 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: 'usr-0',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'sub-ag-test',
      agencyId: 'ag-test',
      planId: 'plan-starter',
      billingCycle: 'monthly',
      customPrice: 2999,
      customMaxSeats: 5,
      startDate,
      endDate,
      creditsAllocated: 1000,
      creditsUsed: 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: 'usr-0',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function generateDefaultAssignedNumbers(): AssignedNumber[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'num-1',
      phoneNumber: '+918064272029',
      agencyId: 'ag-1',
      assignedUserId: 'usr-1',
      status: 'active',
      assignedBy: 'usr-0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'num-2',
      phoneNumber: '+918064272030',
      agencyId: 'ag-1',
      assignedUserId: 'usr-3',
      status: 'active',
      assignedBy: 'usr-0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'num-3',
      phoneNumber: '+918064272031',
      agencyId: 'ag-2',
      assignedUserId: 'usr-5',
      status: 'active',
      assignedBy: 'usr-0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'num-4',
      phoneNumber: '+918064272032',
      agencyId: 'ag-2',
      assignedUserId: 'usr-6',
      status: 'active',
      assignedBy: 'usr-0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'num-5',
      phoneNumber: '+918064272033',
      agencyId: 'ag-1',
      assignedUserId: null,
      status: 'unassigned',
      assignedBy: 'usr-0',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function generateDefaultUsers(): User[] {
  const passwordHash = bcrypt.hashSync('Demo@12345', 8);
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-0',
      agencyId: null,
      name: 'Super Admin',
      email: 'superadmin@demo.com',
      passwordHash,
      role: 'Super Admin',
      status: 'Available',
      appearance: 'light',
      team: 'Platform HQ',
      assignedMobileNumber: '+918064272029',
      avatarInitials: 'SA',
      active: true,
      lastLogin: now,
    },
    {
      id: 'usr-1',
      agencyId: 'ag-1',
      name: 'Aarav Mehta',
      email: 'admin@demo.com',
      passwordHash,
      role: 'Agency Admin',
      status: 'Available',
      appearance: 'light',
      team: 'Operations HQ',
      personalMobile: '+919820110001',
      address: '402, Trade Tower, BKC, Mumbai',
      assignedMobileNumber: '+918064272029',
      avatarInitials: 'AM',
      active: true,
      lastLogin: now,
    },
    {
      id: 'usr-2',
      agencyId: 'ag-1',
      name: 'Priya Sharma',
      email: 'manager@demo.com',
      passwordHash,
      role: 'Manager',
      status: 'Available',
      appearance: 'light',
      team: 'West-B',
      avatarInitials: 'PS',
      active: true,
      lastLogin: now,
    },
    {
      id: 'usr-5',
      agencyId: 'ag-2',
      name: 'Neha Kulkarni',
      email: 'zenith.admin@demo.com',
      passwordHash,
      role: 'Agency Admin',
      status: 'Available',
      appearance: 'light',
      team: 'South-C',
      assignedMobileNumber: '+918064272031',
      avatarInitials: 'NK',
      active: true,
      lastLogin: now,
    },
    {
      id: 'usr-6',
      agencyId: 'ag-2',
      name: 'Siddharth Rao',
      email: 'siddharth.r@zenithdebt.in',
      passwordHash,
      role: 'Employee',
      status: 'Available',
      appearance: 'light',
      team: 'East-D',
      assignedMobileNumber: '+918064272032',
      avatarInitials: 'SR',
      active: true,
      lastLogin: now,
    },
    {
      id: 'usr-3',
      agencyId: 'ag-1',
      name: 'Rohan Verma',
      email: 'agent@demo.com',
      passwordHash,
      role: 'Employee',
      status: 'Available',
      appearance: 'light',
      team: 'North-A',
      personalMobile: '+919820110003',
      address: '214, Sector 18, Gurugram',
      assignedMobileNumber: '+918064272030',
      avatarInitials: 'RV',
      active: true,
      lastLogin: now,
    },
    {
      id: 'usr-4',
      agencyId: 'ag-1',
      name: 'Vikram Singh',
      email: 'fos@demo.com',
      passwordHash,
      role: 'FOS',
      status: 'Available',
      appearance: 'light',
      team: 'Field Ops',
      avatarInitials: 'VS',
      active: true,
      lastLogin: now,
    },
  ];
}

export function generateFreshBusinessData(options: { count?: number; seed?: number } = {}) {
  const count = options.count ?? 300;
  const rng = createRng(options.seed ?? 20261204);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const randInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;

  // 20 Agents
  const agents: AgentPerformance[] = Array.from({ length: 20 }, (_, i) => {
    const name = i === 0 ? 'Rohan Verma' : `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 3) % LAST_NAMES.length]}`;
    const statuses: Array<'Available' | 'Break' | 'Offline'> = ['Available', 'Available', 'Available', 'Break', 'Offline'];
    const ptpCount = randInt(10, 45);
    const callsHandled = randInt(50, 155);
    return {
      id: `agt-${String(i + 1).padStart(2, '0')}`,
      name,
      team: GROUPS[i % GROUPS.length],
      status: statuses[i % statuses.length],
      callsHandled,
      ptpCount,
      cbkCount: randInt(4, 22),
      collectedAmount: randInt(75000, 520000),
      conversionRate: Number(((ptpCount / callsHandled) * 100).toFixed(1)),
      avgHandleTimeSec: randInt(130, 320),
    };
  });

  // 5 FOS
  const fosBaseCoords = [
    { zone: 'Mumbai South', lat: 19.0176, lng: 72.8562 },
    { zone: 'Andheri West', lat: 19.1197, lng: 72.8464 },
    { zone: 'Thane Central', lat: 19.2183, lng: 72.9781 },
    { zone: 'Navi Mumbai', lat: 19.033, lng: 73.0297 },
    { zone: 'Bandra Kurla', lat: 19.0653, lng: 72.8679 },
  ];
  const fos: FosOfficer[] = fosBaseCoords.map((coord, idx) => ({
    id: `fos-${idx + 1}`,
    name: ['Vikram Singh', 'Rajesh Nair', 'Manoj Tiwari', 'Deepak Joshi', 'Amitabh Das'][idx],
    phone: `+91000000800${idx + 1}`,
    zone: coord.zone,
    status: (['On Route', 'At Customer', 'On Route', 'Available', 'At Customer'] as const)[idx],
    lat: coord.lat,
    lng: coord.lng,
    assignedAccounts: Math.ceil(count / 5),
    visitedToday: randInt(5, 18),
    collectedToday: randInt(38000, 175000),
    lastPing: new Date(Date.now() - randInt(1, 9) * 60000).toISOString(),
    batteryPct: randInt(52, 96),
  }));

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const todayCount = Math.max(12, Math.floor(count * 0.35));

  // Generate accounts with non-routable fake phones (+910000000001 .. +910000000300)
  const accounts: Account[] = Array.from({ length: count }, (_, i) => {
    const agent = agents[i % agents.length];
    const fosOfficer = fos[i % fos.length];
    const bucketDef = BUCKET_DEFS[i % BUCKET_DEFS.length];
    const dpd = randInt(bucketDef.minDpd, bucketDef.maxDpd);
    // Guarantee all 8 dispositions (especially PTP, CBK, BPTP, LPTP) appear in Today's slice
    const disposition = i < todayCount ? DISPOSITIONS[i % DISPOSITIONS.length] : pick(DISPOSITIONS);
    const principalAmount = randInt(25000, 480000);
    const overdueAmount = Math.min(principalAmount, Math.round(principalAmount * (0.15 + rng() * 0.6)));
    const daysAgo = i < todayCount ? 0 : randInt(1, 29);
    const lastContactedAt =
      daysAgo === 0
        ? `${todayPrefix}T${String(randInt(8, 16)).padStart(2, '0')}:${String(randInt(10, 55)).padStart(2, '0')}:00.000Z`
        : new Date(Date.now() - daysAgo * 86400000 - randInt(0, 3600000 * 6)).toISOString();
    const nextFollowUpAt = new Date(Date.now() + randInt(1, 7) * 86400000).toISOString();
    const fn = FIRST_NAMES[randInt(0, FIRST_NAMES.length - 1)];
    const ln = LAST_NAMES[randInt(0, LAST_NAMES.length - 1)];
    const city = pick(CITIES);
    const fakePhone = `+9100000${String(i + 1).padStart(5, '0')}`;
    const fakeAlt = `+9100001${String(i + 1).padStart(5, '0')}`;

    return {
      id: `acc-${String(i + 1).padStart(4, '0')}`,
      accountNumber: `AC-${20260000 + i + 1}`,
      customerName: `${fn} ${ln}`,
      crNumber: `CR-${900100 + i + 1}`,
      phone: fakePhone,
      altPhone: fakeAlt,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}${i}@example.invalid`,
      address: `${randInt(12, 480)}, Sector ${randInt(1, 28)}, ${city} (${PORTFOLIOS[i % PORTFOLIOS.length]})`,
      city,
      source: pick(SOURCES),
      campaign: pick(CAMPAIGNS),
      group: pick(GROUPS),
      bucket: bucketDef.label,
      tcl: pick(TCLS),
      fosId: fosOfficer.id,
      fosName: fosOfficer.name,
      agentId: agent.id,
      agentName: agent.name,
      principalAmount,
      overdueAmount,
      ptpAmount: disposition === 'PTP' || disposition === 'LPTP' ? Math.round(overdueAmount * 0.75) : 0,
      dpd,
      disposition,
      dpCode: `${disposition}-${randInt(1, 3)}`,
      vintage: pick(VINTAGES),
      lastContactedAt,
      nextFollowUpAt,
      status: disposition === 'PAID' ? 'Settled' : disposition === 'DISP' ? 'Escalated' : 'Active',
    };
  });

  // Add 2 clearly labelled TEST accounts using TEST_PHONE_1 / TEST_PHONE_2 from .env
  const testPhone1 = normalizeToE164(process.env.TEST_PHONE_1 || '') || '+910000009901';
  const testPhone2 = normalizeToE164(process.env.TEST_PHONE_2 || '') || '+910000009902';
  const testAccounts: Account[] = [
    {
      id: 'acc-test-001',
      accountNumber: 'AC-TEST-001',
      customerName: 'TEST Account 1 (Live Call)',
      crNumber: 'CR-TEST-001',
      phone: testPhone1,
      altPhone: testPhone1,
      email: 'test1@solvance.invalid',
      address: 'Test Lab 1, Mumbai',
      city: 'Mumbai',
      source: 'In-House Dialer',
      campaign: 'Q4-Prime-Recovery',
      group: 'North-A',
      bucket: 'B1 (31-60)',
      tcl: 'TCL-Tier1',
      fosId: fos[0].id,
      fosName: fos[0].name,
      agentId: agents[0].id,
      agentName: agents[0].name,
      principalAmount: 120000,
      overdueAmount: 42000,
      ptpAmount: 25000,
      dpd: 45,
      disposition: 'PTP',
      dpCode: 'PTP-1',
      vintage: '3-6M',
      lastContactedAt: `${todayPrefix}T09:30:00.000Z`,
      nextFollowUpAt: new Date(Date.now() + 86400000).toISOString(),
      status: 'Active',
    },
    {
      id: 'acc-test-002',
      accountNumber: 'AC-TEST-002',
      customerName: 'TEST Account 2 (Live Call)',
      crNumber: 'CR-TEST-002',
      phone: testPhone2,
      altPhone: testPhone2,
      email: 'test2@solvance.invalid',
      address: 'Test Lab 2, Pune',
      city: 'Pune',
      source: 'Field App',
      campaign: 'Auto-Loan-90+',
      group: 'West-B',
      bucket: 'B2 (61-90)',
      tcl: 'TCL-Tier2',
      fosId: fos[1].id,
      fosName: fos[1].name,
      agentId: agents[0].id,
      agentName: agents[0].name,
      principalAmount: 240000,
      overdueAmount: 78000,
      ptpAmount: 0,
      dpd: 72,
      disposition: 'CBK',
      dpCode: 'CBK-1',
      vintage: '6-12M',
      lastContactedAt: `${todayPrefix}T10:15:00.000Z`,
      nextFollowUpAt: new Date(Date.now() + 86400000 * 2).toISOString(),
      status: 'Active',
    },
  ];
  accounts.unshift(...testAccounts);

  const notes: AccountNote[] = accounts.slice(0, Math.min(80, accounts.length)).map((acc, i) => ({
    id: `note-${i + 1}`,
    accountId: acc.id,
    author: acc.agentName,
    content: `Verified EMI schedule for ${acc.bucket}. Customer prefers UPI link.`,
    createdAt: acc.lastContactedAt,
  }));

  const callLogs: CallLogEntry[] = accounts.slice(0, Math.min(90, accounts.length)).map((acc, i) => ({
    id: `call-${i + 1}`,
    accountId: acc.id,
    agentName: acc.agentName,
    disposition: acc.disposition,
    durationSec: randInt(60, 310),
    notes: `Outbound connect on ${acc.accountNumber}. Outcome: ${acc.disposition}.`,
    calledAt: acc.lastContactedAt,
  }));

  const ptpHistory: PtpRecord[] = accounts
    .filter((a) => ['PTP', 'CBK', 'BPTP', 'LPTP'].includes(a.disposition))
    .slice(0, 120)
    .map((acc, i) => ({
      id: `ptp-${i + 1}`,
      accountId: acc.id,
      type: acc.disposition === 'CBK' ? 'CBK' : 'PTP',
      amount: acc.ptpAmount || Math.round(acc.overdueAmount * 0.5),
      promisedDate: acc.nextFollowUpAt.slice(0, 10),
      mode: pick(['UPI', 'NEFT', 'Card', 'Cash']),
      status: acc.disposition === 'BPTP' ? 'Broken' : acc.disposition === 'PAID' ? 'Kept' : 'Open',
      createdBy: acc.agentName,
      createdAt: acc.lastContactedAt,
    }));

  const allocations: AllocationHistoryEntry[] = accounts.slice(0, Math.min(120, accounts.length)).map((acc, i) => ({
    id: `alloc-${i + 1}`,
    accountId: acc.id,
    assignedTo: acc.agentName,
    role: 'Agent',
    assignedBy: 'Priya Sharma',
    assignedAt: new Date(Date.now() - randInt(1, 25) * 86400000).toISOString(),
  }));

  const documents: AccountDocument[] = accounts.slice(0, Math.min(60, accounts.length)).map((acc, i) => ({
    id: `doc-${i + 1}`,
    accountId: acc.id,
    name: i % 2 === 0 ? `Loan_Schedule_${acc.accountNumber}.pdf` : `KYC_Summary_${acc.crNumber}.pdf`,
    type: 'PDF',
    uploadedAt: new Date(Date.now() - randInt(3, 45) * 86400000).toISOString().slice(0, 10),
    size: `${randInt(180, 920)} KB`,
  }));

  const tasks: TaskItem[] = Array.from({ length: Math.min(30, accounts.length) }, (_, i) => {
    const cols: TaskItem['column'][] = ['todo', 'in_progress', 'review', 'done'];
    const priorities: TaskItem['priority'][] = ['Low', 'Medium', 'High', 'Urgent'];
    const acc = accounts[i];
    return {
      id: `tsk-${i + 1}`,
      title: `Follow up ${acc.disposition} (${acc.accountNumber})`,
      description: `Bucket ${acc.bucket} • Overdue ₹${acc.overdueAmount.toLocaleString('en-IN')}`,
      column: cols[i % cols.length],
      priority: priorities[i % priorities.length],
      assignee: acc.agentName,
      accountNumber: acc.accountNumber,
      dueDate: new Date(Date.now() + randInt(-2, 6) * 86400000).toISOString().slice(0, 10),
      tags: [acc.bucket.split(' ')[0], acc.disposition],
    };
  });

  const payments: PaymentRecord[] = Array.from({ length: Math.min(45, accounts.length) }, (_, i) => {
    const acc = accounts[i];
    const modes: PaymentRecord['mode'][] = ['UPI', 'NEFT', 'Card', 'Cash', 'Cheque'];
    const statuses: PaymentRecord['status'][] = ['Cleared', 'Cleared', 'Cleared', 'Pending', 'Processing', 'Bounced'];
    return {
      id: `pay-${i + 1}`,
      receiptNo: `RCPT-${65000 + i + 1}`,
      accountNumber: acc.accountNumber,
      customerName: acc.customerName,
      amount: randInt(3500, 75000),
      mode: modes[i % modes.length],
      status: statuses[i % statuses.length],
      collectedBy: i % 3 === 0 ? acc.fosName : acc.agentName,
      paidAt: new Date(Date.now() - randInt(0, 29) * 86400000).toISOString(),
      campaign: acc.campaign,
    };
  });

  const history: HistoryEvent[] = Array.from({ length: Math.min(60, accounts.length) }, (_, i) => {
    const acc = accounts[i];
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
      summary: `${type} logged for ${acc.customerName} (${acc.accountNumber}) — ${acc.disposition}`,
      timestamp: new Date(Date.now() - i * 1000 * 60 * 25).toISOString(),
      metadata: { bucket: acc.bucket, overdue: acc.overdueAmount },
    };
  });

  const notifications: NotificationItem[] = [
    { id: 'ntf-1', title: 'High-Value PTP Due Today', message: `${accounts[0].accountNumber} has a PTP due today.`, accountNumber: accounts[0].accountNumber, severity: 'warning', read: false, createdAt: new Date(Date.now() - 120000).toISOString() },
    { id: 'ntf-2', title: 'Broken PTP Alert', message: `${accounts[2].accountNumber} missed commitment.`, accountNumber: accounts[2].accountNumber, severity: 'danger', read: false, createdAt: new Date(Date.now() - 480000).toISOString() },
    { id: 'ntf-3', title: 'Payment Cleared', message: `Payment cleared on ${accounts[4].accountNumber}.`, accountNumber: accounts[4].accountNumber, severity: 'success', read: false, createdAt: new Date(Date.now() - 900000).toISOString() },
  ];

  const liveActivity: ActivityFeedItem[] = history.slice(0, 12).map((h, i) => ({
    id: `act-${i + 1}`,
    type: (['PTP', 'CBK', 'PAYMENT', 'FOS', 'BPTP', 'LPTP'] as const)[i % 6],
    message: h.summary,
    agentName: h.actor,
    accountNumber: h.accountNumber,
    amount: randInt(4000, 45000),
    timestamp: h.timestamp,
  }));

  const seededAssignees = [
    { userId: 'usr-1', agentName: 'Aarav Mehta', agencyId: 'ag-1', assignedNumberId: 'num-1', callerId: '+918064272029' },
    { userId: 'usr-3', agentName: 'Rohan Verma', agencyId: 'ag-1', assignedNumberId: 'num-2', callerId: '+918064272030' },
    { userId: 'usr-5', agentName: 'Neha Kulkarni', agencyId: 'ag-2', assignedNumberId: 'num-3', callerId: '+918064272031' },
    { userId: 'usr-6', agentName: 'Siddharth Rao', agencyId: 'ag-2', assignedNumberId: 'num-4', callerId: '+918064272032' },
  ];

  const calls: TelephonyCallRecord[] = accounts.slice(2, 28).map((acc, i) => {
    const assignee = seededAssignees[i % seededAssignees.length];
    const isMissed = i % 7 === 0;
    const isInbound = i % 4 === 0;
    const durationSec = isMissed ? 0 : 60 + ((i * 17) % 210);
    const costInr = Number(((durationSec / 60) * 0.45).toFixed(2));
    const startedAt = new Date(Date.now() - (i + 1) * 1000 * 60 * 20).toISOString();
    return {
      id: `tcall-${i + 1}`,
      callUuid: `vbz-seed-${20000 + i + 1}`,
      agencyId: assignee.agencyId,
      userId: assignee.userId,
      assignedNumberId: assignee.assignedNumberId,
      callerId: assignee.callerId,
      recipientNumber: acc.phone,
      direction: isInbound ? 'inbound' : 'outbound',
      from: isInbound ? acc.phone : assignee.callerId,
      to: isInbound ? assignee.callerId : acc.phone,
      maskedFrom: isInbound ? maskPhoneNumber(acc.phone) : assignee.callerId,
      maskedTo: isInbound ? assignee.callerId : maskPhoneNumber(acc.phone),
      accountId: acc.id,
      accountNumber: acc.accountNumber,
      customerName: acc.customerName,
      overdueAmount: acc.overdueAmount,
      agentId: assignee.userId,
      agentName: assignee.agentName,
      campaign: acc.campaign,
      status: isMissed ? 'missed' : 'completed',
      disposition: isMissed ? 'NO_ANSWER' : acc.disposition,
      wrapUpNotes: isMissed ? 'Auto-logged missed inbound call' : `Discussed ${acc.bucket} dues.`,
      startedAt,
      answeredAt: isMissed ? undefined : startedAt,
      endedAt: startedAt,
      durationSec,
      durationSeconds: durationSec,
      billsec: durationSec,
      costInr,
      callCost: costInr,
      recordingReady: !isMissed,
      recordingUrl: !isMissed ? `/api/telephony/recordings/vbz-seed-${20000 + i + 1}/stream` : undefined,
      hangupCause: isMissed ? 'NO_ANSWER' : 'NORMAL_CLEARING',
      mosScore: isMissed ? undefined : 4.3,
    };
  });

  const modules: Record<string, ModuleItem[]> = {
    'smart-rewards': [
      { id: 'sr-1', name: 'Zero-BPTP Streak Bonus', category: 'Agent Incentive', status: 'Active', owner: 'Priya Sharma', metricLabel: 'Qualifying Agents', metricValue: '14 / 20', updatedAt: todayPrefix, description: 'Rewards agents maintaining <5% broken PTP rate across weekly buckets.' },
      { id: 'sr-2', name: 'Early Bird Collection Tier', category: 'Customer Offer', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Redeemed', metricValue: '128 accounts', updatedAt: todayPrefix, description: '2% fee waiver on full overdue settlement within 48 hours of PTP.' },
    ],
    'smart-rmi': [
      { id: 'rmi-1', name: 'WhatsApp Payment Link Flow', category: 'Omnichannel', status: 'Active', owner: 'Neha Kulkarni', metricLabel: 'CTR', metricValue: '34.8%', updatedAt: todayPrefix, description: 'Automated UPI intent link sent immediately after PTP confirmation.' },
    ],
    assessment: [
      { id: 'asm-1', name: 'Q4 Compliance & Call QA', category: 'Quality Audit', status: 'Active', owner: 'Priya Sharma', metricLabel: 'Avg QA Score', metricValue: '92.4%', updatedAt: todayPrefix, description: 'Mandatory script adherence, empathy, and regulatory disclosure checks.' },
    ],
    milestone: [
      { id: 'ms-1', name: 'December ₹1.5 Cr Recovery', category: 'Monthly Target', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Progress', metricValue: '74.2%', updatedAt: todayPrefix, description: 'Combined tele-calling + field recovery target for December.' },
    ],
    'smart-obd': [
      { id: 'obd-1', name: 'Morning PTP Reminder Blast', category: 'Voice Broadcast', status: 'Active', owner: 'Rohan Verma', metricLabel: 'Answered', metricValue: '1,420 / 2,100', updatedAt: todayPrefix, description: 'Automated outbound dialer campaign for today’s due PTPs.' },
    ],
    'portfolio-settings': [
      { id: 'ps-1', name: 'Prime Retail Auto Loans', category: 'Portfolio Config', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Accounts', metricValue: String(Math.floor(count / 5)), updatedAt: todayPrefix, description: 'Grace period 3 days, max settlement discount 10%.' },
    ],
    'auto-allocation': [
      { id: 'aa-1', name: 'Round-Robin B0/B1 Balancing', category: 'Allocation Rule', status: 'Active', owner: 'Aarav Mehta', metricLabel: 'Max Load', metricValue: '25 accts/agent', updatedAt: todayPrefix, description: 'Distributes fresh B0/B1 accounts evenly among Available agents.' },
    ],
  };

  return {
    agents,
    fos,
    accounts,
    notes,
    callLogs,
    ptpHistory,
    allocations,
    documents,
    tasks,
    payments,
    history,
    notifications,
    liveActivity,
    calls,
    modules,
    testAccounts,
  };
}
