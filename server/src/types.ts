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
  recommended?: boolean;
  isCustom?: boolean;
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
  subscriptionStatus?: 'pending' | 'active' | 'suspended';
  planId?: string | null;
  planName?: string | null;
  planStartDate?: string | null;
  renewalDate?: string | null;
  seatsTotal?: number;
  seatsUsed?: number;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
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
  toursDisabled?: boolean;
  canUploadAndDelete?: boolean;
  credentialsUpdatedAt?: string;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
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

export interface AuthSession {
  id: string;
  userId: string;
  agencyId: string | null;
  role: Role;
  refreshTokenHash: string;
  previousRefreshTokenHash?: string | null;
  previousTokenGraceUntil?: string | null;
  rememberMe: boolean;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  inactivityExpiresAt: string;
  revokedAt?: string | null;
  revokeReason?: string | null;
}

export interface PasswordResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string | null;
  createdAt: string;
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
  toursDisabled?: boolean;
  canUploadAndDelete?: boolean;
  subscriptionStatus?: 'pending' | 'active' | 'suspended';
  credentialsUpdatedAt?: string;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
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
  allocationBatchId?: string | null;
  state?: string;
  pincode?: string;
  dueDate?: string;
  extraJson?: Record<string, string | number | boolean | null>;
  createdAt?: string;
  updatedAt?: string;
  allocationDate?: string; // YYYY-MM-DD (drives date-window filtering)
  outstanding?: number;
  emiAmount?: number;
  product?: string;
  uploadedBy?: string;
  uploadBatchId?: string | null;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
  lastFieldStatus?: CustomerFieldStatus | null;
  lastFieldStatusAt?: string | null;
  lastFieldVisitId?: string | null;
  lat?: number | null;
  lng?: number | null;
  status: 'Active' | 'Settled' | 'Escalated' | 'Legal';
}

export interface PortfolioConfig {
  id: string;
  agencyId?: string | null;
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
  expiryDate?: string; // YYYY-MM-DD (inclusive until 23:59:59 IST)
  originalExpiryDate?: string;
  expiryExtendedCount?: number;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
  status: 'Active' | 'Paused' | 'Inactive' | 'Archived' | 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'SUSPENDED';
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
  agencyId?: string | null;
  accountNumber: string;
  customerName?: string;
  actor: string;
  actorRole?: Role;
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

export interface PortfolioValueHistoryEntry {
  id: string;
  portfolioId: string;
  changedBy: string;
  changedAt: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}

export interface AllocationBatch {
  id: string;
  portfolioId: string;
  agencyId?: string | null;
  type: 'random' | 'shuffle' | 'revert' | 'transfer';
  paramsJson: Record<string, unknown>;
  accountsCount: number;
  status: 'completed' | 'reverted';
  createdBy: string;
  createdAt: string;
  revertedAt?: string | null;
}

export interface BatchAllocationHistoryEntry {
  id: string;
  batchId: string;
  accountId: string;
  fromAgentId: string;
  fromAgentName: string;
  toAgentId: string;
  toAgentName: string;
  fromPortfolioId: string;
  toPortfolioId: string;
  fromAllocationFrom?: string;
  fromAllocationTo?: string;
}

export interface RevertPolicy {
  id: string;
  portfolioId: string | null;
  agencyId?: string | null;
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

export interface UploadJob {
  id: string;
  agencyId?: string | null;
  type: 'create_portfolio' | 'add_accounts' | 'update_accounts';
  portfolioId?: string;
  fileName: string;
  totalRows: number;
  processedRows: number;
  successRows: number;
  failedRows: number;
  errors: { row: number; accountNo?: string; field?: string; message: string }[];
  status: 'queued' | 'processing' | 'completed' | 'failed';
  createdBy: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  userName?: string;
  role?: Role;
  action: string;
  entity: string;
  entityId: string;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  ip?: string | null;
  detailsJson: Record<string, unknown>;
  createdAt: string;
}

export interface AllocationFeedback {
  id: string;
  allocationId: string;
  employeeId: string;
  employeeName: string;
  callStatus: string;
  disposition: DispositionCode;
  remarks: string;
  ptpDate?: string | null;
  ptpAmount?: number | null;
  nextFollowupAt?: string | null;
  createdAt: string;
}

export interface AllocationWindow {
  id: string;
  scope: 'GLOBAL' | 'PORTFOLIO' | 'AGENCY';
  scopeId: string | null;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  locked: boolean;
  maxMonthsAgency: number;
  setBy: string;
  updatedAt: string;
}

export type DataRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'REVOKED';

export interface DataRequest {
  id: string;
  requestType?: 'OLD_DATA' | 'EXPIRY_EXTENSION';
  requestedBy: string;
  requesterName?: string;
  requesterRole: Role;
  agencyId: string | null;
  agencyName?: string;
  portfolioId: string | null;
  portfolioName?: string;
  dateFrom: string;
  dateTo: string;
  requestedExpiryDate?: string | null;
  reason: string;
  status: DataRequestStatus;
  decidedBy?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  createdAt: string;
}

export interface PortfolioExpiryHistory {
  id: string;
  portfolioId: string;
  oldExpiryDate: string | null;
  newExpiryDate: string;
  changedBy: string;
  role: Role;
  reason: string;
  createdAt: string;
}

export interface DataGrant {
  id: string;
  requestId: string | null;
  grantedToAgencyId: string | null;
  grantedToUserId: string | null;
  portfolioId: string | null;
  dateFrom: string;
  dateTo: string;
  accessMode: 'VIEW_ONLY' | 'VIEW_EXPORT';
  expiresAt: string;
  createdBy: string;
  createdAt: string;
  revokedAt?: string | null;
}

export type PolicyRoleKey = 'EMPLOYEE' | 'AGENCY' | 'ADMIN' | 'SUPER_ADMIN';

export interface AllocationPermissionMatrix {
  maxMonthsAgency: number;
  maxExpiryDays: number;
  maskSensitiveForEmployee: boolean;
  maskSensitiveForAgency: boolean;
  employeeExportEnabled: boolean;
  adminEditDeleteEnabled: boolean;
  updatedAt: string;
  updatedBy: string;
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

export interface FieldVisitDetailUpdate {
  id: string;
  visitId: string;
  fieldName: string;
  oldValue: string;
  newValue: string;
  createdAt: string;
}

export interface FieldVisitPhoto {
  id: string;
  visitId: string | null;
  agencyId: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  uploadedBy: string;
  createdAt: string;
}

export interface FieldVisit {
  id: string;
  agencyId: string;
  employeeId: string;
  employeeName: string;
  customerId: string;
  accountNumber: string;
  customerName: string;
  customerPhone: string;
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
  feedbackNotes: string;
  ptpDate: string | null;
  ptpAmount: number | null;
  photoId: string | null;
  photoStorageKey: string | null;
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
  changedFields: string[];
  idempotencyKey?: string | null;
  isDeleted: boolean;
}

export interface FieldVisitExportJob {
  id: string;
  agencyId: string;
  requestedBy: string;
  requestedByName: string;
  format: 'csv' | 'xlsx';
  filtersJson: Record<string, unknown>;
  filtersSummary: string;
  rowCount: number;
  status: 'processing' | 'ready' | 'failed';
  storageKey: string | null;
  fileName: string;
  errorMessage: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface FieldWorkSummary {
  totalVisits: number;
  visitsToday: number;
  visitsThisWeek: number;
  photoCoveragePct: number;
  countsByStatus: Record<CustomerFieldStatus, number>;
  visitsPerEmployee: { employeeId: string; employeeName: string; count: number }[];
}
