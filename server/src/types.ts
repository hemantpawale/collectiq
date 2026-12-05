export type Role = 'Super Admin' | 'Agency Admin' | 'Employee' | 'Admin' | 'Manager' | 'Agent' | 'FOS';

export type AgencyStatus = 'active' | 'suspended';

export type PlanStatus = 'active' | 'archived';
export type BillingCycle = 'monthly' | 'annual';
export type PaymentStatus = 'paid' | 'pending' | 'overdue' | 'trial';
export type SubscriptionStatus = 'active' | 'expiring_soon' | 'expired' | 'suspended';

export interface SubscriptionPlan {
  id: string;
  planName: string;
  description?: string;
  monthlyPrice: number;
  annualPrice?: number;
  maxEmployeeSeats: number;
  includedCallingDids: number;
  includedVoiceCredits: number;
  overageRatePerMin?: number;
  featuresJson: string[];
  status: PlanStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AgencySubscription {
  id: string;
  agencyId: string;
  planId: string;
  billingCycle: BillingCycle;
  customPrice: number;
  customMaxSeats: number;
  startDate: string;
  endDate: string;
  creditsAllocated: number;
  creditsUsed: number;
  paymentStatus: PaymentStatus;
  subscriptionStatus: SubscriptionStatus;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Agency {
  id: string;
  agencyName: string;
  registrationNumber?: string;
  contactEmail: string;
  contactPhone: string;
  defaultDid?: string | null;
  maxSeats: number;
  status: AgencyStatus;
  createdAt: string;
  updatedAt: string;
}

export type AssignedNumberStatus = 'active' | 'unassigned' | 'released';

export interface AssignedNumber {
  id: string;
  phoneNumber: string;
  agencyId: string;
  assignedUserId: string | null;
  status: AssignedNumberStatus;
  assignedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type CredentialAuditAction =
  | 'admin_created'
  | 'email_updated'
  | 'password_reset'
  | 'email_and_password_updated';

export interface CredentialAuditLog {
  id: string;
  actorUserId: string;
  targetUserId: string;
  agencyId: string | null;
  actionType: CredentialAuditAction;
  oldEmail: string | null;
  newEmail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export type AgentStatus = 'Available' | 'Break' | 'Offline';

export type DispositionCode = 'PTP' | 'CBK' | 'BPTP' | 'LPTP' | 'PAID' | 'NC' | 'RNR' | 'DISP';

export interface User {
  id: string;
  employeeCode?: string;
  agencyId: string | null;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  status: AgentStatus;
  appearance?: 'light' | 'dark' | 'system';
  team: string;
  personalMobile?: string;
  address?: string;
  assignedMobileNumber?: string;
  avatarInitials: string;
  active: boolean;
  lastLogin: string;
  hasCompletedOnboarding?: boolean;
  credentialsUpdatedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SafeUser {
  id: string;
  employeeCode?: string;
  agencyId: string | null;
  name: string;
  email: string;
  role: Role;
  status: AgentStatus;
  appearance?: 'light' | 'dark' | 'system';
  team: string;
  personalMobile?: string;
  address?: string;
  assignedMobileNumber?: string;
  avatarInitials: string;
  active: boolean;
  lastLogin: string;
  hasCompletedOnboarding?: boolean;
  credentialsUpdatedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Account {
  id: string;
  agencyId?: string | null;
  accountNumber: string;
  customerName: string;
  crNumber: string;
  phone: string;
  altPhone: string;
  email: string;
  address: string;
  city: string;
  source: string;
  campaign: string;
  group: string;
  bucket: string;
  tcl: string;
  fosId: string;
  fosName: string;
  agentId: string;
  agentName: string;
  principalAmount: number;
  overdueAmount: number;
  ptpAmount: number;
  dpd: number;
  disposition: DispositionCode;
  dpCode: string;
  vintage: string;
  lastContactedAt: string;
  nextFollowUpAt: string;
  portfolioId?: string;
  allocationFrom?: string;
  allocationTo?: string;
  status: 'Active' | 'Settled' | 'Escalated' | 'Legal';
}

export interface PortfolioConfig {
  id: string;
  agencyId?: string | null;
  name: string;
  code: string;
  productType: string;
  bucket: string;
  minOverdueAmount: number;
  maxOverdueAmount: number;
  minLoanAmount: number;
  maxLoanAmount: number;
  allocationFrom: string;
  allocationTo: string;
  status: 'Active' | 'Paused';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountNote {
  id: string;
  accountId: string;
  author: string;
  content: string;
  createdAt: string;
}

export interface CallLogEntry {
  id: string;
  accountId: string;
  agentName: string;
  disposition: DispositionCode;
  durationSec: number;
  notes: string;
  calledAt: string;
}

export interface PtpRecord {
  id: string;
  accountId: string;
  type: 'PTP' | 'CBK';
  amount: number;
  promisedDate: string;
  mode: string;
  status: 'Open' | 'Kept' | 'Broken' | 'Completed';
  createdBy: string;
  createdAt: string;
}

export interface AllocationHistoryEntry {
  id: string;
  accountId: string;
  assignedTo: string;
  role: 'Agent' | 'FOS';
  assignedBy: string;
  assignedAt: string;
}

export interface AccountDocument {
  id: string;
  accountId: string;
  name: string;
  type: string;
  uploadedAt: string;
  size: string;
}

export interface AgentPerformance {
  id: string;
  agencyId?: string | null;
  name: string;
  team: string;
  status: AgentStatus;
  callsHandled: number;
  ptpCount: number;
  cbkCount: number;
  collectedAmount: number;
  conversionRate: number;
  avgHandleTimeSec: number;
}

export interface FosOfficer {
  id: string;
  name: string;
  phone: string;
  zone: string;
  status: 'On Route' | 'At Customer' | 'Available' | 'Offline';
  lat: number;
  lng: number;
  assignedAccounts: number;
  visitedToday: number;
  collectedToday: number;
  lastPing: string;
  batteryPct: number;
}

export interface TaskItem {
  id: string;
  agencyId?: string | null;
  title: string;
  description: string;
  column: 'todo' | 'in_progress' | 'review' | 'done';
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  assignee: string;
  accountNumber: string;
  dueDate: string;
  tags: string[];
}

export interface PaymentRecord {
  id: string;
  agencyId?: string | null;
  receiptNo: string;
  accountNumber: string;
  customerName: string;
  amount: number;
  mode: 'UPI' | 'NEFT' | 'Card' | 'Cash' | 'Cheque';
  status: 'Cleared' | 'Pending' | 'Bounced' | 'Processing';
  collectedBy: string;
  paidAt: string;
  campaign: string;
}

export interface HistoryEvent {
  id: string;
  accountNumber: string;
  customerName: string;
  actor: string;
  actorRole: Role;
  type: 'Call' | 'PTP' | 'Payment' | 'FOS Visit' | 'SMS/OBD' | 'Allocation' | 'Escalation' | 'Note';
  summary: string;
  timestamp: string;
  metadata?: Record<string, string | number>;
}

export interface DpCodeMetric {
  code: string;
  label: string;
  count: number;
  amount: number;
  percentage: number;
  color: string;
}

export interface ActivityFeedItem {
  id: string;
  agencyId?: string | null;
  type: 'PTP' | 'CBK' | 'BPTP' | 'LPTP' | 'PAYMENT' | 'FOS';
  message: string;
  agentName: string;
  accountNumber: string;
  amount?: number;
  timestamp: string;
}

export interface ModuleItem {
  id: string;
  name: string;
  category: string;
  status: 'Active' | 'Paused' | 'Draft' | 'Completed';
  owner: string;
  metricLabel: string;
  metricValue: string;
  updatedAt: string;
  description: string;
}

export interface NotificationItem {
  id: string;
  agencyId?: string | null;
  title: string;
  message: string;
  accountNumber?: string;
  severity: 'info' | 'warning' | 'success' | 'danger';
  read: boolean;
  createdAt: string;
}

export interface ActiveCallItem {
  id: string;
  agencyId?: string | null;
  agentName: string;
  accountNumber: string;
  customerName: string;
  durationSec: number;
  direction: 'Outbound' | 'Inbound';
  status: 'Connected' | 'On Hold' | 'Wrapping Up';
}

export interface DeviceItem {
  id: string;
  agencyId?: string | null;
  label: string;
  type: 'Softphone' | 'FOS Handheld' | 'Dialer Trunk';
  owner: string;
  status: 'Online' | 'Degraded';
  latencyMs: number;
}

export interface ScreenShareItem {
  id: string;
  agencyId?: string | null;
  agentName: string;
  supervisorName: string;
  accountNumber: string;
  startedAt: string;
}
