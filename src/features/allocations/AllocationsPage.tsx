import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Calendar,
  Columns3,
  Download,
  Eye,
  FileText,
  Filter,
  History,
  Lock,
  MessageSquarePlus,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppMode } from '@/hooks/useAppMode';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch, API_BASE } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { Account, PortfolioConfig } from '@/types';
import { formatCurrency } from '@/lib/utils';
import {
  FeedbackModal,
  ManageWindowModal,
  RequestOlderDataModal,
  UploadAllocationsModal,
} from './AllocationModals';
import {
  AddEditAllocationModal,
  AllocationEditTarget,
  ExportAllocationsModal,
} from './AllocationExtraModals';
import { CreatePortfolioWizardModal } from './CreatePortfolioWizardModal';
import { EditExpiryModal } from './EditExpiryModal';

interface ScopedAllocation extends Account {
  allocationDate: string;
  isGranted?: boolean;
  grantAccessMode?: 'VIEW_ONLY' | 'VIEW_EXPORT';
  feedbackCount?: number;
}

interface AllocationsResponse {
  items: ScopedAllocation[];
  total: number;
  page: number;
  totalPages: number;
  windowInfo: {
    allowed: boolean;
    effectiveFrom: string;
    effectiveTo: string;
    minAllowedFrom: string | null;
    maxAllowedTo: string | null;
    bannerText: string;
    locked: boolean;
  };
  activeGrantsCount: number;
  portfolioExpired?: boolean;
  portfolioStats?: {
    totalInPortfolio: number;
    allocatedInPortfolio: number;
    unallocatedInPortfolio: number;
  };
  selectedPortfolio?: {
    id: string;
    name: string;
    expiryDate: string | null;
    expiryState: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'NO_EXPIRY';
    daysLeft: number | null;
  } | null;
  permissions: {
    roleKey: 'EMPLOYEE' | 'AGENCY' | 'ADMIN' | 'SUPER_ADMIN';
    maxMonthsAgency: number;
    maxExpiryDays?: number;
    employeeExportEnabled: boolean;
    adminEditDeleteEnabled: boolean;
  };
  agents: { id: string; name: string; role: string; team: string }[];
  agencies: { id: string; agencyName: string }[];
  uploadBatches: { id: string; fileName: string; createdAt: string }[];
}

function formatDdmmyyyy(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

function getIstMonthRange(monthsBack = 0, singlePrevMonth = false) {
  const now = new Date(Date.now() + 330 * 60 * 1000);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (singlePrevMonth) {
    return {
      from: new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10),
      to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
    };
  }
  return {
    from: new Date(Date.UTC(y, m - monthsBack, 1)).toISOString().slice(0, 10),
    to: new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10),
  };
}

export function AllocationsPage() {
  const { isMobileApp } = useAppMode();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);
  const { dialOutbound, setSoftphoneOpen } = useTelephonyStore();

  const roleKey: 'EMPLOYEE' | 'AGENCY' | 'ADMIN' | 'SUPER_ADMIN' =
    user?.role === 'Super Admin'
      ? 'SUPER_ADMIN'
      : user?.role === 'Admin' || user?.role === 'Manager'
        ? 'ADMIN'
        : user?.role === 'Agency Admin'
          ? 'AGENCY'
          : 'EMPLOYEE';

  const curMonth = useMemo(() => getIstMonthRange(0), []);
  const sixMonths = useMemo(() => getIstMonthRange(5), []);

  const [queueOpened, setQueueOpened] = useState(false);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState('');
  const [allocationFrom, setAllocationFrom] = useState(
    roleKey === 'EMPLOYEE' ? curMonth.from : sixMonths.from,
  );
  const [allocationTo, setAllocationTo] = useState(curMonth.to);
  const [monthChip, setMonthChip] = useState<'this' | 'last' | '3m' | '6m' | 'custom'>(
    roleKey === 'EMPLOYEE' ? 'this' : '6m',
  );

  // More Filters
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [agencyFilter, setAgencyFilter] = useState('');
  const [assignedToFilter, setAssignedToFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [bucketFilter, setBucketFilter] = useState('');
  const [dpdMin, setDpdMin] = useState('');
  const [dpdMax, setDpdMax] = useState('');
  const [overdueMin, setOverdueMin] = useState('');
  const [overdueMax, setOverdueMax] = useState('');
  const [cityState, setCityState] = useState('');
  const [dispositionFilter, setDispositionFilter] = useState('');
  const [ptpFrom, setPtpFrom] = useState('');
  const [ptpTo, setPtpTo] = useState('');
  const [feedbackStatus, setFeedbackStatus] = useState<'' | 'given' | 'not_given'>('');
  const [uploadBatchId, setUploadBatchId] = useState('');
  const [includeGranted, setIncludeGranted] = useState(false);

  // Table & Sort & Pagination
  const [data, setData] = useState<AllocationsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('allocationDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assignAgentId, setAssignAgentId] = useState('');
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  // Modals
  const [uploadOpen, setUploadOpen] = useState(false);
  const [addEditOpen, setAddEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AllocationEditTarget | null>(null);
  const [feedbackTarget, setFeedbackTarget] = useState<{ id: string; name: string } | null>(null);
  const [windowModalOpen, setWindowModalOpen] = useState(false);
  const [requestOldOpen, setRequestOldOpen] = useState(false);
  const [requestDefaultType, setRequestDefaultType] = useState<'OLD_DATA' | 'EXPIRY_EXTENSION'>('OLD_DATA');
  const [requestDefaultPortfolioId, setRequestDefaultPortfolioId] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [createWizardOpen, setCreateWizardOpen] = useState(false);
  const [editExpiryTarget, setEditExpiryTarget] = useState<PortfolioConfig | null>(null);
  const [expiryFilter, setExpiryFilter] = useState<'' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED'>('');

  const [visibleCols, setVisibleCols] = useState({
    customer: true,
    bucket: true,
    campaign: true,
    agent: true,
    allocDate: true,
    overdue: true,
    disposition: true,
  });

  const loadPortfolios = useCallback(() => {
    void apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolios')
      .then((res) => setPortfolios(res.portfolios))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios]);

  const visiblePortfolios = useMemo(() => {
    if (!expiryFilter || (roleKey !== 'ADMIN' && roleKey !== 'SUPER_ADMIN')) return portfolios;
    return portfolios.filter((p) => p.expiryState === expiryFilter);
  }, [portfolios, expiryFilter, roleKey]);

  const selectedPortfolioObj = useMemo(
    () => portfolios.find((p) => p.id === selectedCampaign) || null,
    [portfolios, selectedCampaign],
  );
  const isSelectedPortfolioExpired = Boolean(
    data?.portfolioExpired || selectedPortfolioObj?.isExpired,
  );

  const queryParams = useMemo(() => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: '15',
      search,
      sortBy,
      sortDir,
      dateFrom: allocationFrom,
      dateTo: allocationTo,
    });
    if (selectedCampaign) params.set('portfolioId', selectedCampaign);
    if (agencyFilter) params.set('agencyId', agencyFilter);
    if (assignedToFilter) params.set('assignedTo', assignedToFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (bucketFilter) params.set('bucket', bucketFilter);
    if (dpdMin) params.set('dpdMin', dpdMin);
    if (dpdMax) params.set('dpdMax', dpdMax);
    if (overdueMin) params.set('overdueMin', overdueMin);
    if (overdueMax) params.set('overdueMax', overdueMax);
    if (cityState) params.set('cityState', cityState);
    if (dispositionFilter) params.set('disposition', dispositionFilter);
    if (ptpFrom) params.set('ptpFrom', ptpFrom);
    if (ptpTo) params.set('ptpTo', ptpTo);
    if (feedbackStatus) params.set('feedbackStatus', feedbackStatus);
    if (uploadBatchId) params.set('uploadBatchId', uploadBatchId);
    if (includeGranted) params.set('includeGranted', 'true');
    return params;
  }, [
    page, search, sortBy, sortDir, allocationFrom, allocationTo, selectedCampaign,
    agencyFilter, assignedToFilter, statusFilter, bucketFilter, dpdMin, dpdMax,
    overdueMin, overdueMax, cityState, dispositionFilter, ptpFrom, ptpTo,
    feedbackStatus, uploadBatchId, includeGranted,
  ]);

  const load = useCallback(async () => {
    if (!queueOpened) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<AllocationsResponse>(`/allocations?${queryParams.toString()}`);
      setData(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load allocations';
      setErrorMsg(msg);
      addToast({ title: 'Allocation query blocked', description: msg, variant: 'warning' });
    } finally {
      setLoading(false);
    }
  }, [queueOpened, queryParams, addToast]);

  useEffect(() => {
    if (queueOpened) void load();
  }, [queueOpened, load]);

  const applyMonthChip = (chip: 'this' | 'last' | '3m' | '6m') => {
    if (roleKey === 'EMPLOYEE') return;
    setMonthChip(chip);
    const range =
      chip === 'this'
        ? getIstMonthRange(0)
        : chip === 'last'
          ? getIstMonthRange(1, true)
          : chip === '3m'
            ? getIstMonthRange(2)
            : getIstMonthRange(5);
    setAllocationFrom(range.from);
    setAllocationTo(range.to);
    setPage(1);
  };

  const handleOpenQueue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocationFrom || !allocationTo) {
      addToast({ title: 'Allocation Date Limit is required', variant: 'warning' });
      return;
    }
    if (allocationTo < allocationFrom) {
      addToast({ title: 'To Date must be on or after From Date', variant: 'error' });
      return;
    }
    if (queueOpened && page === 1) {
      void load();
      return;
    }
    setPage(1);
    setQueueOpened(true);
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const toggleAll = () => {
    if (!data) return;
    setSelectedIds(selectedIds.length === data.items.length ? [] : data.items.map((i) => i.id));
  };

  const handleBulkAssign = async () => {
    if (!selectedIds.length || !assignAgentId) {
      addToast({ title: 'Select accounts and an employee first', variant: 'warning' });
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/accounts/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({
          accountIds: selectedIds,
          agentId: assignAgentId,
          allocationFrom,
          allocationTo,
        }),
      });
      addToast({ title: 'Bulk assignment complete', description: res.message, variant: 'success' });
      setSelectedIds([]);
      void load();
    } catch (err) {
      addToast({ title: 'Assignment failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleSoftDelete = async (acc: ScopedAllocation) => {
    if (!window.confirm(`Remove allocation "${acc.accountNumber}" (${acc.customerName})?`)) return;
    try {
      await apiFetch(`/allocations/${acc.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: 'User removed from Allocations queue' }),
      });
      addToast({ title: 'Allocation moved to archive (soft deleted)', variant: 'success' });
      void load();
    } catch (err) {
      addToast({ title: 'Delete failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleCall = async (acc: ScopedAllocation) => {
    setSoftphoneOpen(true);
    try {
      await dialOutbound({
        to: acc.phone,
        accountId: acc.id,
      });
    } catch {
      // SoftphoneWidget handles error toast
    }
  };

  const downloadTemplate = async () => {
    const res = await fetch(`${API_BASE}/allocations/template`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'solvance-allocations-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const canModify =
    (roleKey === 'SUPER_ADMIN' ||
      (roleKey === 'AGENCY' && !isSelectedPortfolioExpired) ||
      (roleKey === 'ADMIN' && (data?.permissions?.adminEditDeleteEnabled ?? true)));

  const canExport =
    roleKey !== 'EMPLOYEE' || Boolean(data?.permissions?.employeeExportEnabled);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Allocations"
        description="Role-scoped account allocations, date-window controls, feedback, and archived data access."
        breadcrumbs={['Overview', 'Allocations']}
      />

      {/* Gate Filter Card */}
      <Card className="p-4 sm:p-5">
        <form onSubmit={handleOpenQueue} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
            <div className="flex flex-col gap-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-text-secondary">Portfolio / Campaign</span>
                {(roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN') && (
                  <select
                    aria-label="Filter portfolios by expiry state"
                    value={expiryFilter}
                    onChange={(e) => setExpiryFilter(e.target.value as '' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED')}
                    className="h-6 rounded border border-border bg-bg-surface px-1.5 text-[11px] text-text-secondary"
                  >
                    <option value="">All States</option>
                    <option value="ACTIVE">Active</option>
                    <option value="EXPIRING_SOON">Expiring Soon</option>
                    <option value="EXPIRED">Expired</option>
                  </select>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedCampaign}
                  onChange={(e) => setSelectedCampaign(e.target.value)}
                  className="h-10 min-w-0 flex-1 rounded-control border border-border bg-bg-surface px-3 text-sm text-text"
                >
                  <option value="">All Portfolios</option>
                  {visiblePortfolios.map((p) => {
                    const expTag =
                      p.expiryState === 'EXPIRED'
                        ? ' (EXPIRED)'
                        : p.expiryState === 'EXPIRING_SOON'
                          ? ` (Expiring · ${p.daysLeft ?? 0}d)`
                          : p.expiryDate
                            ? ` (Active · ${formatDdmmyyyy(p.expiryDate)})`
                            : '';
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name}{expTag}
                      </option>
                    );
                  })}
                </select>
                {(roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN') && selectedPortfolioObj && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    title="Edit Portfolio Expiry"
                    onClick={() => setEditExpiryTarget(selectedPortfolioObj)}
                    className="h-10 shrink-0 px-2.5 text-xs"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            <label className="flex flex-col gap-1 text-xs">
              <span className="flex items-center gap-1 font-medium text-text-secondary">
                Date Limit From ({formatDdmmyyyy(allocationFrom)})
                {roleKey === 'EMPLOYEE' && <Lock className="h-3 w-3 text-text-muted" />}
              </span>
              <input
                type="date"
                value={allocationFrom}
                readOnly={roleKey === 'EMPLOYEE'}
                min={roleKey === 'AGENCY' && !includeGranted ? sixMonths.from : undefined}
                max={roleKey === 'EMPLOYEE' ? curMonth.to : undefined}
                onChange={(e) => {
                  setMonthChip('custom');
                  setAllocationFrom(e.target.value);
                }}
                className="h-10 rounded-control border border-border bg-bg-surface px-3 text-sm text-text read-only:opacity-70"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span className="flex items-center gap-1 font-medium text-text-secondary">
                Date Limit To ({formatDdmmyyyy(allocationTo)})
                {roleKey === 'EMPLOYEE' && <Lock className="h-3 w-3 text-text-muted" />}
              </span>
              <input
                type="date"
                value={allocationTo}
                readOnly={roleKey === 'EMPLOYEE'}
                onChange={(e) => {
                  setMonthChip('custom');
                  setAllocationTo(e.target.value);
                }}
                className="h-10 rounded-control border border-border bg-bg-surface px-3 text-sm text-text read-only:opacity-70"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1">
              <Button type="submit" className="min-h-[40px] whitespace-nowrap px-4">
                {queueOpened ? <Unlock className="h-4 w-4 shrink-0" /> : <Lock className="h-4 w-4 shrink-0" />}
                {queueOpened ? 'Refresh Queue' : 'Open Allocation Queue'}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-[40px] whitespace-nowrap px-3"
                onClick={() => setMoreFiltersOpen((v) => !v)}
              >
                <Filter className="h-4 w-4 shrink-0" />
                More Filters
              </Button>
            </div>
          </div>

          {/* Quick Month Chips */}
          {roleKey !== 'EMPLOYEE' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1 text-text-muted">Allocation Month:</span>
              {(
                [
                  ['this', 'This Month'],
                  ['last', 'Last Month'],
                  ['3m', 'Last 3 Months'],
                  ['6m', 'Last 6 Months'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => applyMonthChip(k)}
                  className={`rounded-full px-3 py-1 font-medium transition-colors ${
                    monthChip === k
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-bg-muted/50 text-text-secondary hover:text-text'
                  }`}
                >
                  {label}
                </button>
              ))}
              {(roleKey === 'AGENCY' || roleKey === 'ADMIN') && (
                <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={includeGranted}
                    onChange={(e) => setIncludeGranted(e.target.checked)}
                  />
                  <span>Include granted archived data</span>
                </label>
              )}
            </div>
          )}

          {/* Collapsible More Filters */}
          {moreFiltersOpen && (
            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              {(roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN') && (
                <select value={agencyFilter} onChange={(e) => setAgencyFilter(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5">
                  <option value="">All Agencies</option>
                  {(data?.agencies || []).map((a) => (
                    <option key={a.id} value={a.id}>{a.agencyName}</option>
                  ))}
                </select>
              )}
              <select value={assignedToFilter} onChange={(e) => setAssignedToFilter(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5">
                <option value="">All Assigned Employees</option>
                {(data?.agents || []).map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.role})</option>
                ))}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5">
                <option value="">All Statuses</option>
                {['Active', 'Settled', 'Escalated', 'Legal'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input placeholder="Bucket (e.g. 0-30, 61-90)" value={bucketFilter} onChange={(e) => setBucketFilter(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5" />
              <div className="flex gap-2">
                <input type="number" placeholder="DPD Min" value={dpdMin} onChange={(e) => setDpdMin(e.target.value)} className="h-9 w-1/2 rounded-lg border border-border bg-bg-surface px-2.5" />
                <input type="number" placeholder="DPD Max" value={dpdMax} onChange={(e) => setDpdMax(e.target.value)} className="h-9 w-1/2 rounded-lg border border-border bg-bg-surface px-2.5" />
              </div>
              <div className="flex gap-2">
                <input type="number" placeholder="Overdue Min ₹" value={overdueMin} onChange={(e) => setOverdueMin(e.target.value)} className="h-9 w-1/2 rounded-lg border border-border bg-bg-surface px-2.5" />
                <input type="number" placeholder="Overdue Max ₹" value={overdueMax} onChange={(e) => setOverdueMax(e.target.value)} className="h-9 w-1/2 rounded-lg border border-border bg-bg-surface px-2.5" />
              </div>
              <input placeholder="City or State" value={cityState} onChange={(e) => setCityState(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5" />
              <select value={dispositionFilter} onChange={(e) => setDispositionFilter(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5">
                <option value="">All Dispositions</option>
                {['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select value={feedbackStatus} onChange={(e) => setFeedbackStatus(e.target.value as '' | 'given' | 'not_given')} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5">
                <option value="">Feedback: Any</option>
                <option value="given">Feedback Given</option>
                <option value="not_given">Feedback Not Given</option>
              </select>
              <select value={uploadBatchId} onChange={(e) => setUploadBatchId(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5">
                <option value="">All Upload Batches</option>
                {(data?.uploadBatches || []).map((b) => (
                  <option key={b.id} value={b.id}>{b.fileName}</option>
                ))}
              </select>
              <input type="date" aria-label="PTP From" value={ptpFrom} onChange={(e) => setPtpFrom(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5" />
              <input type="date" aria-label="PTP To" value={ptpTo} onChange={(e) => setPtpTo(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2.5" />
            </div>
          )}
        </form>
      </Card>

      {/* Safety Gate Empty State */}
      {!queueOpened ? (
        <Card className="p-8 text-center">
          <Calendar className="mx-auto mb-3 h-10 w-10 text-primary" />
          <h2 className="text-base font-bold text-text">
            Select Portfolio &amp; Date Limit to Open Allocations
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-text-muted">
            To prevent accidental bulk edits across historical portfolios, choose a Portfolio / Campaign and Date Limit, then click &ldquo;Open Allocation Queue&rdquo;.
          </p>
        </Card>
      ) : (
        <>
          {/* Active Window & Expiry Banner */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
              isSelectedPortfolioExpired && roleKey === 'AGENCY'
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-primary/25 bg-primary-soft text-primary'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              <Calendar className="h-4 w-4 shrink-0" />
              {data?.windowInfo?.bannerText ||
                `Showing ${formatDdmmyyyy(allocationFrom)} → ${formatDdmmyyyy(allocationTo)}`}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {roleKey === 'AGENCY' && isSelectedPortfolioExpired && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRequestDefaultType('EXPIRY_EXTENSION');
                    setRequestDefaultPortfolioId(selectedPortfolioObj?.id || '');
                    setRequestOldOpen(true);
                  }}
                >
                  <Calendar className="h-3.5 w-3.5" /> Request Expiry Extension
                </Button>
              )}
              {(roleKey === 'AGENCY' || roleKey === 'ADMIN') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRequestDefaultType('OLD_DATA');
                    setRequestDefaultPortfolioId(selectedPortfolioObj?.id || '');
                    setRequestOldOpen(true);
                  }}
                >
                  <History className="h-3.5 w-3.5" /> Request Older Data
                </Button>
              )}
            </div>
          </div>

          {errorMsg && (
            <Card className="flex flex-wrap items-center justify-between gap-2 border-warning/40 bg-warning-soft p-3 text-xs text-warning-fg">
              <span>{errorMsg}</span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void load()}>
                  Retry
                </Button>
                {(roleKey === 'AGENCY' || roleKey === 'ADMIN') && (
                  <Button size="sm" variant="outline" onClick={() => setRequestOldOpen(true)}>
                    Request Older Data
                  </Button>
                )}
              </div>
            </Card>
          )}

          {/* Role-Specific Toolbar */}
          <Card className="p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text-muted" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setPage(1);
                    setSearch(e.target.value);
                  }}
                  placeholder="Search account no, name, mobile..."
                  className="h-9 w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(roleKey === 'AGENCY' || roleKey === 'SUPER_ADMIN' || roleKey === 'ADMIN') && (
                  <Button size="sm" variant="outline" onClick={() => setCreateWizardOpen(true)}>
                    <Plus className="h-3.5 w-3.5" /> Create Portfolio
                  </Button>
                )}
                {(roleKey === 'AGENCY' || roleKey === 'SUPER_ADMIN') && (
                  <>
                    <Button
                      size="sm"
                      disabled={roleKey === 'AGENCY' && isSelectedPortfolioExpired}
                      title={roleKey === 'AGENCY' && isSelectedPortfolioExpired ? 'Portfolio expired — read-only' : 'Upload Data'}
                      onClick={() => setUploadOpen(true)}
                    >
                      <Upload className="h-3.5 w-3.5" /> Upload Data
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={roleKey === 'AGENCY' && isSelectedPortfolioExpired}
                      title={roleKey === 'AGENCY' && isSelectedPortfolioExpired ? 'Portfolio expired — read-only' : 'Add Record'}
                      onClick={() => { setEditTarget(null); setAddEditOpen(true); }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Record
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void downloadTemplate()}>
                      <FileText className="h-3.5 w-3.5" /> Template
                    </Button>
                  </>
                )}
                {(roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN') && (
                  <Button size="sm" variant="outline" onClick={() => setWindowModalOpen(true)}>
                    <Calendar className="h-3.5 w-3.5" /> Manage Date Window
                  </Button>
                )}
                {roleKey === 'SUPER_ADMIN' && (
                  <Button size="sm" variant="outline" onClick={() => navigate('/administration')}>
                    Data Requests &amp; Grants
                  </Button>
                )}
                {canExport && (
                  <Button size="sm" variant="outline" onClick={() => setExportOpen(true)}>
                    <Download className="h-3.5 w-3.5" /> Export
                  </Button>
                )}
                <div className="relative">
                  <Button size="sm" variant="outline" onClick={() => setShowColumnsMenu((v) => !v)}>
                    <Columns3 className="h-3.5 w-3.5" /> Columns
                  </Button>
                  {showColumnsMenu && (
                    <div className="absolute right-0 top-10 z-30 w-44 rounded-xl border border-border bg-bg-surface p-2 text-xs shadow-lg">
                      {Object.entries(visibleCols).map(([k, v]) => (
                        <label key={k} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-bg-muted">
                          <input
                            type="checkbox"
                            checked={v}
                            onChange={() => setVisibleCols((c) => ({ ...c, [k]: !c[k as keyof typeof c] }))}
                          />
                          <span className="capitalize">{k}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bulk Assign Bar (Non-Employee) */}
            {canModify && selectedIds.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary-soft/60 p-2.5 text-xs">
                <span className="font-semibold text-primary">{selectedIds.length} selected</span>
                <select
                  value={assignAgentId}
                  onChange={(e) => setAssignAgentId(e.target.value)}
                  className="h-8 rounded-lg border border-border bg-bg-surface px-2"
                >
                  <option value="">Assign to Employee...</option>
                  {(data?.agents || []).map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.role})</option>
                  ))}
                </select>
                <Button size="sm" onClick={() => void handleBulkAssign()}>
                  <UserPlus className="h-3.5 w-3.5" /> Apply Bulk Assign
                </Button>
              </div>
            )}

            {loading ? (
              <div className="space-y-2 py-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-2/3" />
              </div>
            ) : isMobileApp ? (
              <div className="space-y-3">
                {(data?.items || []).length === 0 ? (
                  <div className="rounded-xl border border-border bg-bg-muted/30 px-4 py-6 text-center text-xs text-text-muted">
                    {errorMsg ? (
                      <div className="space-y-2">
                        <p className="font-medium text-danger-fg">{errorMsg}</p>
                        <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
                      </div>
                    ) : roleKey === 'EMPLOYEE' ? (
                      <div className="space-y-1">
                        <p className="font-semibold text-text">No accounts allocated to you for this portfolio in the selected date range.</p>
                        {(data?.portfolioStats?.unallocatedInPortfolio ?? 0) > 0 && (
                          <p>
                            {data?.portfolioStats?.unallocatedInPortfolio} account(s) are currently in the unallocated pool. Ask your Agency Admin to assign accounts via Transfer Accounts or Random Allocation.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p>No allocations match the current filters.</p>
                    )}
                  </div>
                ) : (
                  (data?.items || []).map((acc) => (
                    <div
                      key={acc.id}
                      className="space-y-2 rounded-xl border border-border bg-bg-muted/30 p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-text">{acc.customerName}</p>
                          <p className="font-mono text-[11px] text-text-muted">{acc.accountNumber}</p>
                        </div>
                        <div className="flex items-center gap-1">
                          {acc.isGranted && <Badge variant="info">Granted</Badge>}
                          <Badge variant="primary">{acc.disposition}</Badge>
                        </div>
                      </div>
                      <div className="flex justify-between text-[11px] text-text-secondary">
                        <span>{formatDdmmyyyy(acc.allocationDate)} • {acc.bucket}</span>
                        <span className="font-semibold text-text">{formatCurrency(acc.overdueAmount)}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Button size="sm" variant="outline" onClick={() => void handleCall(acc)}>
                          <Phone className="h-3.5 w-3.5" /> Call
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setFeedbackTarget({ id: acc.id, name: acc.customerName })}>
                          <MessageSquarePlus className="h-3.5 w-3.5" /> Feedback
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setSelectedAccountId(acc.id)}>
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="max-h-[540px] overflow-auto rounded-xl border border-border">
                <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-bg-muted text-[11px] uppercase tracking-wider text-text-muted">
                    <tr className="border-b border-border">
                      {canModify && (
                        <th className="w-10 px-3 py-3">
                          <input
                            type="checkbox"
                            checked={Boolean(data?.items.length && selectedIds.length === data.items.length)}
                            onChange={toggleAll}
                            aria-label="Select all rows"
                          />
                        </th>
                      )}
                      <th className="px-3 py-3">
                        <button type="button" onClick={() => toggleSort('accountNumber')} className="inline-flex items-center gap-1 font-semibold">
                          Account No <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      {visibleCols.customer && <th className="px-3 py-3 font-semibold">Customer &amp; Mobile</th>}
                      {visibleCols.bucket && <th className="px-3 py-3 font-semibold">Bucket / DPD</th>}
                      {visibleCols.campaign && <th className="px-3 py-3 font-semibold">Portfolio / Campaign</th>}
                      {visibleCols.agent && <th className="px-3 py-3 font-semibold">Assigned To</th>}
                      {visibleCols.allocDate && (
                        <th className="px-3 py-3">
                          <button type="button" onClick={() => toggleSort('allocationDate')} className="inline-flex items-center gap-1 font-semibold">
                            Alloc Date <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                      )}
                      {visibleCols.overdue && (
                        <th className="px-3 py-3 text-right">
                          <button type="button" onClick={() => toggleSort('overdueAmount')} className="inline-flex items-center gap-1 font-semibold">
                            Overdue ₹ <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                      )}
                      {visibleCols.disposition && <th className="px-3 py-3 font-semibold">Disposition</th>}
                      <th className="px-3 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-bg-surface">
                    {(data?.items || []).length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-10 text-center text-xs text-text-muted">
                          {errorMsg ? (
                            <div className="space-y-2">
                              <p className="font-medium text-danger-fg">{errorMsg}</p>
                              <Button size="sm" variant="outline" onClick={() => void load()}>
                                Retry
                              </Button>
                            </div>
                          ) : roleKey === 'EMPLOYEE' ? (
                            <div className="mx-auto max-w-lg space-y-1">
                              <p className="font-semibold text-text">
                                No accounts allocated to you for this portfolio in the selected date range.
                              </p>
                              {(data?.portfolioStats?.unallocatedInPortfolio ?? 0) > 0 && (
                                <p>
                                  <strong>{data?.portfolioStats?.unallocatedInPortfolio}</strong> account(s) are currently in the unallocated pool. Ask your Agency Admin to assign accounts via Portfolio Settings → Random Allocation or Transfer Accounts.
                                </p>
                              )}
                            </div>
                          ) : (
                            <p>No allocations match the selected portfolio, date range, and filters.</p>
                          )}
                        </td>
                      </tr>
                    ) : (
                      (data?.items || []).map((acc) => (
                      <tr key={acc.id} className="hover:bg-bg-muted/40">
                        {canModify && (
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(acc.id)}
                              onChange={() =>
                                setSelectedIds((ids) =>
                                  ids.includes(acc.id) ? ids.filter((x) => x !== acc.id) : [...ids, acc.id],
                                )
                              }
                            />
                          </td>
                        )}
                        <td className="px-3 py-2.5 font-mono font-semibold text-text">
                          <div className="flex items-center gap-1.5">
                            <span>{acc.accountNumber}</span>
                            {acc.isGranted && <Badge variant="info">Granted</Badge>}
                          </div>
                        </td>
                        {visibleCols.customer && (
                          <td className="px-3 py-2.5">
                            <p className="font-medium text-text">{acc.customerName}</p>
                            <p className="font-mono text-[11px] text-text-muted">{acc.phone}</p>
                          </td>
                        )}
                        {visibleCols.bucket && (
                          <td className="px-3 py-2.5">
                            <span>{acc.bucket || '—'}</span>
                            <span className="ml-1 text-[11px] text-text-muted">({acc.dpd}d)</span>
                          </td>
                        )}
                        {visibleCols.campaign && <td className="px-3 py-2.5 text-text-secondary">{acc.campaign || '—'}</td>}
                        {visibleCols.agent && <td className="px-3 py-2.5">{acc.agentName || acc.fosName || 'Unassigned'}</td>}
                        {visibleCols.allocDate && <td className="px-3 py-2.5 font-mono">{formatDdmmyyyy(acc.allocationDate)}</td>}
                        {visibleCols.overdue && (
                          <td className="px-3 py-2.5 text-right font-mono font-semibold">
                            {formatCurrency(acc.overdueAmount)}
                          </td>
                        )}
                        {visibleCols.disposition && (
                          <td className="px-3 py-2.5">
                            <Badge variant={acc.disposition === 'PTP' || acc.disposition === 'PAID' ? 'success' : 'neutral'}>
                              {acc.disposition}
                            </Badge>
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button size="sm" variant="ghost" title="Call via Softphone" onClick={() => void handleCall(acc)}>
                              <Phone className="h-3.5 w-3.5 text-primary" />
                            </Button>
                            <Button size="sm" variant="ghost" title="Add Feedback" onClick={() => setFeedbackTarget({ id: acc.id, name: acc.customerName })}>
                              <MessageSquarePlus className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="ghost" title="View Details" onClick={() => setSelectedAccountId(acc.id)}>
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {canModify && !acc.isGranted && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Edit"
                                  onClick={() => {
                                    setEditTarget({
                                      id: acc.id,
                                      accountNumber: acc.accountNumber,
                                      customerName: acc.customerName,
                                      phone: acc.phone,
                                      city: acc.city,
                                      state: acc.state,
                                      bucket: acc.bucket,
                                      dpd: acc.dpd,
                                      overdueAmount: acc.overdueAmount,
                                      principalAmount: acc.principalAmount,
                                      allocationDate: acc.allocationDate,
                                      agentId: acc.agentId,
                                      status: acc.status,
                                    });
                                    setAddEditOpen(true);
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button size="sm" variant="ghost" title="Remove (Soft Delete)" onClick={() => void handleSoftDelete(acc)}>
                                  <Trash2 className="h-3.5 w-3.5 text-danger-fg" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {data && data.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-text-muted">
                <span>
                  Page {data.page} of {data.totalPages} ({data.total} records)
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button size="sm" variant="outline" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Drawers & Modals */}
      <AccountDetailDrawer
        accountIdOrNumber={selectedAccountId}
        onClose={() => setSelectedAccountId(null)}
        onMutated={() => void load()}
        portfolioExpired={Boolean(isSelectedPortfolioExpired && (roleKey === 'AGENCY' || roleKey === 'EMPLOYEE'))}
      />
      <UploadAllocationsModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        portfolios={portfolios}
        onUploaded={() => void load()}
      />
      <AddEditAllocationModal
        open={addEditOpen}
        target={editTarget}
        portfolios={portfolios}
        agents={data?.agents || []}
        onClose={() => setAddEditOpen(false)}
        onSaved={() => void load()}
      />
      <FeedbackModal
        open={Boolean(feedbackTarget)}
        allocationId={feedbackTarget?.id || null}
        customerName={feedbackTarget?.name || ''}
        onClose={() => setFeedbackTarget(null)}
        onSaved={() => void load()}
      />
      <ManageWindowModal
        open={windowModalOpen}
        onClose={() => setWindowModalOpen(false)}
        portfolios={portfolios}
        agencies={data?.agencies || []}
        onSaved={() => void load()}
      />
      <RequestOlderDataModal
        open={requestOldOpen}
        onClose={() => setRequestOldOpen(false)}
        portfolios={portfolios}
        defaultRequestType={requestDefaultType}
        defaultPortfolioId={requestDefaultPortfolioId}
      />
      <CreatePortfolioWizardModal
        open={createWizardOpen}
        onClose={() => setCreateWizardOpen(false)}
        maxExpiryDays={data?.permissions?.maxExpiryDays ?? 90}
        isAgency={roleKey === 'AGENCY'}
        onCreated={(pf) => {
          loadPortfolios();
          setSelectedCampaign(pf.id);
        }}
      />
      <EditExpiryModal
        open={Boolean(editExpiryTarget)}
        onClose={() => setEditExpiryTarget(null)}
        portfolio={editExpiryTarget}
        onUpdated={() => {
          loadPortfolios();
          void load();
        }}
      />
      <ExportAllocationsModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        queryParams={queryParams}
      />
    </div>
  );
}
