export type Role = 'Super Admin' | 'Agency Admin' | 'Employee' | 'Admin' | 'Manager' | 'Agent' | 'FOS';
export type AgencyStatus = 'active' | 'suspended';
export type AssignedNumberStatus = 'active' | 'unassigned' | 'released';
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
  recommended?: boolean;
  isCustom?: boolean;
  featuresJson: string[];
  status: PlanStatus;
  createdAt: string;
  updatedAt: string;
  activeAgenciesCount?: number;
}

export interface AgencySubscriptionSummary {
  id: string;
  agencyId: string;
  planId: string;
  planName: string;
  billingCycle: BillingCycle;
  customPrice: number;
  customMaxSeats: number;
  includedCallingDids: number;
  startDate: string;
  endDate: string;
  daysRemaining: number;
  creditsAllocated: number;
  creditsUsed: number;
  paymentStatus: PaymentStatus;
  subscriptionStatus: SubscriptionStatus;
  updatedBy: string;
  updatedAt: string;
}
export type AgentStatus = 'Available' | 'Break' | 'Offline';
export type DispositionCode = 'PTP' | 'CBK' | 'BPTP' | 'LPTP' | 'PAID' | 'NC' | 'RNR' | 'DISP';

export interface Agency {
  id: string;
  agencyName: string;
  registrationNumber?: string;
  contactEmail: string;
  contactPhone: string;
  defaultDid?: string | null;
  maxSeats: number;
  status: AgencyStatus;
  subscriptionStatus?: 'pending' | 'active' | 'suspended';
  planId?: string | null;
  planName?: string | null;
  planStartDate?: string | null;
  renewalDate?: string | null;
  seatsTotal?: number;
  seatsUsed?: number;
  createdAt: string;
  updatedAt: string;
  usedSeats?: number;
  assignedNumbersCount?: number;
  totalCalls?: number;
  totalCreditsUsed?: number;
  primaryAdmin?: { id: string; name: string; email: string; assignedDid?: string | null } | null;
  subscription?: AgencySubscriptionSummary | null;
}

export type CredentialAuditAction =
  | 'admin_created'
  | 'email_updated'
  | 'password_reset'
  | 'email_and_password_updated';

export interface CredentialAuditLog {
  id: string;
  actorUserId: string;
  actorName?: string;
  targetUserId: string;
  targetName?: string;
  agencyId: string | null;
  actionType: CredentialAuditAction;
  oldEmail: string | null;
  newEmail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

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
  assignedCallingNumber?: string | null;
  avatarInitials: string;
  active: boolean;
  lastLogin: string;
  hasCompletedOnboarding?: boolean;
  toursDisabled?: boolean;
  canUploadAndDelete?: boolean;
  subscriptionStatus?: 'pending' | 'active' | 'suspended';
  createdAt?: string;
  updatedAt?: string;
}

export type TourProgressStatus = 'completed' | 'skipped' | 'pending';

export interface UserTourProgress {
  id: string;
  userId: string;
  pageKey: string;
  status: TourProgressStatus;
  lastStep: number;
  updatedAt: string;
}

export interface MyPlanSummary {
  planId: string;
  planName: string;
  billingCycle: BillingCycle;
  maxEmployeeSeats: number;
  usedSeats: number;
  includedCallingDids: number;
  includedVoiceCredits: number;
  creditsUsed: number;
  endDate: string;
  daysRemaining: number;
  subscriptionStatus: SubscriptionStatus;
  featuresJson: string[];
}

export interface Account {
  id: string;
  accountNumber: string;
  customerName: string;
  crNumber: string;
  phone: string;
  altPhone?: string;
  email: string;
  address?: string;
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
  allocationBatchId?: string | null;
  state?: string;
  pincode?: string;
  dueDate?: string;
  extraJson?: Record<string, string | number | boolean | null>;
  createdAt?: string;
  status: 'Active' | 'Settled' | 'Escalated' | 'Legal';
}

export interface PortfolioConfig {
  id: string;
  name: string;
  code: string;
  clientName?: string;
  productType: string;
  description?: string;
  bucket: string;
  minOverdueAmount: number;
  maxOverdueAmount: number;
  minLoanAmount: number;
  maxLoanAmount: number;
  allocationFrom: string;
  allocationTo: string;
  startDate?: string;
  endDate?: string;
  archivedAt?: string | null;
  manualFormatId?: string | null;
  status: 'Active' | 'Paused' | 'Inactive' | 'Archived' | 'EXPIRED';
  agencyId?: string | null;
  expiryDate?: string | null;
  originalExpiryDate?: string | null;
  expiryExtendedCount?: number;
  expiryState?: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'NO_EXPIRY';
  daysLeft?: number | null;
  isExpired?: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  accountCount?: number;
  allocatedCount?: number;
  unallocatedCount?: number;
  totalOverdue?: number;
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
  allocationFrom?: string;
  allocationTo?: string;
}

export interface AccountDocument {
  id: string;
  accountId: string;
  name: string;
  type: string;
  uploadedAt: string;
  size: string;
}

export interface AccountDetailPayload {
  account: Account;
  history: HistoryEvent[];
  payments: PaymentRecord[];
  notes: AccountNote[];
  callLogs: CallLogEntry[];
  ptpHistory: PtpRecord[];
  allocationHistory: AllocationHistoryEntry[];
  documents: AccountDocument[];
  agents: { id: string; name: string; team: string }[];
  fos: { id: string; name: string; zone: string }[];
}

export interface KpiCardData {
  key: 'PTP' | 'CBK' | 'BPTP' | 'LPTP';
  label: string;
  count: number;
  amount: number;
  deltaPct: number;
  sparkline: number[];
}

export interface DpCodeMetric {
  code: string;
  label: string;
  count: number;
  amount: number;
  percentage: number;
  color: string;
}

export interface AgentPerformance {
  id: string;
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

export interface ActivityFeedItem {
  id: string;
  type: 'PTP' | 'CBK' | 'BPTP' | 'LPTP' | 'PAYMENT' | 'FOS';
  message: string;
  agentName: string;
  accountNumber: string;
  amount?: number;
  timestamp: string;
}

export interface BadgeCounts {
  calls: number;
  devices: number;
  screenShare: number;
  notifications: number;
}

export interface DashboardPayload {
  kpis: {
    ptp: KpiCardData;
    cbk: KpiCardData;
    bptp: KpiCardData;
    lptp: KpiCardData;
  };
  dpFlows: DpCodeMetric[];
  dpVintage: DpCodeMetric[];
  filterOptions: {
    sources: string[];
    campaigns: string[];
    groups: string[];
    buckets: string[];
    tcls: string[];
    fos: string[];
  };
  accounts: Account[];
  totalMatched: number;
  leaderboard: AgentPerformance[];
  activityFeed: ActivityFeedItem[];
  badgeCounts: BadgeCounts;
  updatedAt: string;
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
  title: string;
  message: string;
  accountNumber?: string;
  severity: 'info' | 'warning' | 'success' | 'danger';
  read: boolean;
  createdAt: string;
}

export interface ActiveCallItem {
  id: string;
  agentName: string;
  accountNumber: string;
  customerName: string;
  durationSec: number;
  direction: 'Outbound' | 'Inbound';
  status: 'Connected' | 'On Hold' | 'Wrapping Up';
}

export interface DeviceItem {
  id: string;
  label: string;
  type: 'Softphone' | 'FOS Handheld' | 'Dialer Trunk';
  owner: string;
  status: 'Online' | 'Degraded';
  latencyMs: number;
}

export interface ScreenShareItem {
  id: string;
  agentName: string;
  supervisorName: string;
  accountNumber: string;
  startedAt: string;
}

export type DpCategory =
  | 'PTP'
  | 'CBK'
  | 'BPTP'
  | 'LPTP'
  | 'RNR'
  | 'Wrong Number'
  | 'Dispute'
  | 'Paid'
  | 'Other';

export interface DpCodeConfig {
  id: string;
  code: string;
  label: string;
  category: DpCategory;
  color: string;
  requiresDate: boolean;
  requiresAmount: boolean;
  requiresRemark: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface PortfolioValuesConfig {
  id: string;
  portfolioId: string;
  targetCollectionAmount: number;
  targetPercent: number;
  dpdRangeMin: number;
  dpdRangeMax: number;
  bucketLabel: string;
  callAttemptsPerDay: number;
  maxAttemptsPerAccount: number;
  callingHoursStart: string;
  callingHoursEnd: string;
  priorityWeight: number;
  ptpValidityDays: number;
  updatedBy: string;
  updatedAt: string;
}

export interface AllocationBatch {
  id: string;
  portfolioId: string;
  type: 'random' | 'shuffle' | 'revert' | 'transfer';
  paramsJson: Record<string, unknown>;
  accountsCount: number;
  status: 'completed' | 'reverted';
  createdBy: string;
  createdAt: string;
  revertedAt?: string | null;
}

export interface RevertPolicy {
  id: string;
  portfolioId: string | null;
  name: string;
  conditionType: 'no_contact_days' | 'no_ptp_days' | 'no_call_attempts';
  threshold: number;
  action: 'return_to_pool' | 'move_to_portfolio';
  targetPortfolioId?: string | null;
  runTime: string;
  isActive: boolean;
  lastRunAt?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface RevertPolicyRun {
  id: string;
  policyId: string;
  policyName: string;
  runAt: string;
  affectedCount: number;
  affectedAccountIds: string[];
  triggeredBy: string;
}

export type VisibilityMode = 'show' | 'mask' | 'hide';

export interface DataVisibilityRule {
  id: string;
  roleOrUser: string;
  portfolioId: string | null;
  fieldName: string;
  visibility: VisibilityMode;
}

export interface CampaignFormat {
  id: string;
  name: string;
  channel: 'SMS' | 'WhatsApp' | 'Email' | 'Voice';
  templateBody: string;
  variablesJson: string[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManualFormatColumn {
  name: string;
  required: boolean;
  type: 'text' | 'number' | 'date' | 'phone' | 'email';
  order: number;
  sample: string;
}

export interface ManualFormat {
  id: string;
  name: string;
  portfolioId: string | null;
  columnsJson: ManualFormatColumn[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type CustomerFieldStatus =
  | 'CONTACTED'
  | 'PROMISE_TO_PAY'
  | 'PARTIAL_PAYMENT_MADE'
  | 'PAID_IN_FULL'
  | 'REFUSED'
  | 'NOT_AVAILABLE'
  | 'WRONG_ADDRESS'
  | 'DISPUTE'
  | 'OTHER';

export interface FieldVisitListItem {
  id: string;
  agencyId: string;
  employeeId: string;
  employeeName: string;
  customerId: string;
  accountNumber: string;
  customerName: string;
  customerPhoneMasked: string;
  campaignId: string | null;
  campaignName: string;
  visitedAt: string;
  submittedAt: string;
  updatedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  locationUnavailable: boolean;
  customerStatus: CustomerFieldStatus;
  customerStatusReason: string | null;
  feedbackPreview: string;
  ptpDate: string | null;
  ptpAmount: number | null;
  hasPhoto: boolean;
  photoThumbnailUrl: string | null;
  changedFields: string[];
}

export interface FieldVisitDetailUpdate {
  id: string;
  visitId: string;
  fieldName: string;
  oldValue: string;
  newValue: string;
  createdAt: string;
}

export interface FieldVisitDetail extends FieldVisitListItem {
  feedbackNotes: string;
  photoUrl: string | null;
  customerSnapshot: {
    customerName: string;
    accountNumber: string;
    phone: string;
    altPhone?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    bucket?: string;
    dpd?: number;
    overdueAmount?: number;
    campaign?: string;
    lat?: number | null;
    lng?: number | null;
  };
  detailUpdates: FieldVisitDetailUpdate[];
  distanceFromCustomerM: number | null;
  distanceAlert: boolean;
  history: FieldVisitListItem[];
}

export interface FieldWorkSummary {
  totalVisits: number;
  visitsToday: number;
  visitsThisWeek: number;
  photoCoveragePct: number;
  countsByStatus: Record<CustomerFieldStatus, number>;
  visitsPerEmployee: { employeeId: string; employeeName: string; count: number }[];
}

export interface FieldVisitExportJob {
  id: string;
  agencyId: string;
  requestedBy: string;
  requestedByName: string;
  format: 'csv' | 'xlsx';
  filtersSummary: string;
  rowCount: number;
  status: 'processing' | 'ready' | 'failed';
  fileName: string;
  errorMessage: string | null;
  expiresAt: string;
  createdAt: string;
  downloadUrl?: string | null;
}
