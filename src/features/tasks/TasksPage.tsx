import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Phone, RotateCcw, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { DpCodeConfig, FollowUpTask, FollowUpTaskType, PortfolioConfig } from '@/types';
import { formatCurrency } from '@/lib/utils';

const LIST_META: Record<FollowUpTaskType, { title: string; slug: string }> = {
  CBK: { title: 'CBK List (Callbacks)', slug: '/tasks/cbk' },
  PTP: { title: 'PTP List (Promises to Pay)', slug: '/tasks/ptp' },
  BPTP: { title: 'BPTP List (Broken Promises)', slug: '/tasks/bptp' },
  TRACE: { title: 'Trace List', slug: '/tasks/trace' },
  REFUSAL: { title: 'Refusal List', slug: '/tasks/refusal' },
};

function resolveListType(pathname: string): FollowUpTaskType {
  if (pathname.includes('/ptp')) return 'PTP';
  if (pathname.includes('/bptp')) return 'BPTP';
  if (pathname.includes('/trace')) return 'TRACE';
  if (pathname.includes('/refusal')) return 'REFUSAL';
  return 'CBK';
}

export function TasksPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const addToast = useUIStore((s) => s.addToast);
  const { setSoftphoneOpen } = useTelephonyStore();

  const activeType = resolveListType(location.pathname);
  const isEmployee = user?.role === 'Employee' || user?.role === 'Agent' || user?.role === 'FOS';
  const isAdminReadOnly = !isEmployee;

  const [tasks, setTasks] = useState<FollowUpTask[]>([]);
  const [summary, setSummary] = useState({
    totalTasks: 0,
    flowAccounts: 0,
    flowPos: 0,
    vintageAccounts: 0,
    vintagePos: 0,
  });
  const [loading, setLoading] = useState(true);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [dpCodes, setDpCodes] = useState<DpCodeConfig[]>([]);
  const [staffList, setStaffList] = useState<Array<{ id: string; name: string }>>([]);

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [staffId, setStaffId] = useState('');
  const [campaign, setCampaign] = useState('');
  const [portfolioId, setPortfolioId] = useState('');
  const [dpCode, setDpCode] = useState('');
  const [search, setSearch] = useState('');

  // Selected row detail / employee feedback
  const [selectedTask, setSelectedTask] = useState<FollowUpTask | null>(null);
  const [drawerAccount, setDrawerAccount] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('10:00');
  const [updateRemarks, setUpdateRemarks] = useState('');

  const loadMeta = useCallback(async () => {
    try {
      const [pfRes, dpRes] = await Promise.all([
        apiFetch<{ portfolios: PortfolioConfig[]; agents?: Array<{ id: string; name: string }> }>(
          '/portfolio-settings/portfolios?pageSize=200',
        ).catch(() => ({ portfolios: [], agents: [] })),
        apiFetch<{ dpCodes: DpCodeConfig[] }>('/portfolio-settings/dp-codes').catch(() => ({ dpCodes: [] })),
      ]);
      setPortfolios(pfRes.portfolios || []);
      setStaffList(pfRes.agents || []);
      setDpCodes(dpRes.dpCodes || []);
    } catch {
      // ignore meta load error
    }
  }, []);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('type', activeType);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (!isEmployee && staffId) params.set('staffId', staffId);
      if (campaign) params.set('campaign', campaign);
      if (portfolioId) params.set('portfolioId', portfolioId);
      if (dpCode) params.set('dpCode', dpCode);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiFetch<{
        tasks: FollowUpTask[];
        summary: typeof summary;
      }>(`/tasks/followups?${params.toString()}`);
      setTasks(res.tasks);
      setSummary(res.summary);
    } catch (err) {
      addToast({
        title: 'Failed to load follow-up list',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [activeType, fromDate, toDate, isEmployee, staffId, campaign, portfolioId, dpCode, search, addToast]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleClear = () => {
    setFromDate('');
    setToDate('');
    setStaffId('');
    setCampaign('');
    setPortfolioId('');
    setDpCode('');
    setSearch('');
  };

  const handleEmployeeTaskAction = async (status: 'Completed' | 'Rescheduled') => {
    if (!selectedTask || isAdminReadOnly) return;
    try {
      await apiFetch(`/tasks/followups/${selectedTask.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          dueDate: status === 'Rescheduled' && rescheduleDate ? rescheduleDate : undefined,
          dueTime: status === 'Rescheduled' && rescheduleTime ? rescheduleTime : undefined,
          remarks: updateRemarks.trim() || selectedTask.remarks,
        }),
      });
      addToast({ title: `Task ${status.toLowerCase()}`, variant: 'success' });
      setSelectedTask(null);
      await loadTasks();
    } catch (err) {
      addToast({
        title: 'Task update denied',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Follow-up List — ${LIST_META[activeType].title}`}
        breadcrumbs={['Operations', 'Tasks', LIST_META[activeType].title]}
        onRefresh={() => void loadTasks()}
        refreshing={loading}
      />

      {/* Quick Sub-list Switcher */}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(LIST_META) as FollowUpTaskType[]).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={activeType === k ? 'primary' : 'outline'}
            onClick={() => navigate(LIST_META[k].slug)}
          >
            {LIST_META[k].title}
          </Button>
        ))}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">From Date</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">To Date</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            />
          </div>
          {!isEmployee && (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-text-muted">Staff</label>
              <select
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
              >
                <option value="">All Staff</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">Portfolio</label>
            <select
              value={portfolioId}
              onChange={(e) => setPortfolioId(e.target.value)}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            >
              <option value="">All Portfolios</option>
              {portfolios.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">DP Code</label>
            <select
              value={dpCode}
              onChange={(e) => setDpCode(e.target.value)}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            >
              <option value="">All DP Codes</option>
              {dpCodes.map((d) => (
                <option key={d.id} value={d.code}>
                  {d.code} — {d.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Acc, name, mobile..."
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>
          <div className="flex items-end gap-2">
            <Button size="sm" variant="outline" onClick={handleClear} className="w-full">
              <RotateCcw className="h-3.5 w-3.5" /> Clear
            </Button>
          </div>
        </div>
      </Card>

      {/* Flow vs Vintage Deduplicated KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] font-medium text-text-muted">Flow Accounts</p>
          <p className="mt-1 text-xl font-bold text-text">{summary.flowAccounts}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium text-text-muted">Flow POS</p>
          <p className="mt-1 text-xl font-bold text-text">{formatCurrency(summary.flowPos)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium text-text-muted">Vintage Accounts</p>
          <p className="mt-1 text-xl font-bold text-text">{summary.vintageAccounts}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-medium text-text-muted">Vintage POS</p>
          <p className="mt-1 text-xl font-bold text-text">{formatCurrency(summary.vintagePos)}</p>
        </Card>
      </div>

      {/* Follow-up Table */}
      <Card className="p-4">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : tasks.length === 0 ? (
          <EmptyState
            title={`No ${activeType} follow-up tasks found`}
            description="Adjust your date or filter criteria, or record follow-up feedback on an assigned account."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">ID</th>
                  <th className="py-2.5 pr-3 font-medium">Customer First Name</th>
                  <th className="py-2.5 pr-3 font-medium">Customer Last Name</th>
                  <th className="py-2.5 pr-3 font-medium">Customer Mobile</th>
                  <th className="py-2.5 pr-3 font-medium">Acc No.</th>
                  <th className="py-2.5 pr-3 font-medium">Portfolio</th>
                  <th className="py-2.5 pr-3 font-medium">Portfolio Category</th>
                  <th className="py-2.5 pr-3 font-medium">Group</th>
                  <th className="py-2.5 pr-3 font-medium">Allocated To</th>
                  <th className="py-2.5 pr-3 font-medium">Due Date/Time</th>
                  <th className="py-2.5 pr-3 font-medium">DP Code</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 font-medium">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tasks.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => {
                      setSelectedTask(t);
                      setRescheduleDate(t.dueDate);
                      setRescheduleTime(t.dueTime || '10:00');
                      setUpdateRemarks(t.remarks);
                    }}
                    className="cursor-pointer hover:bg-bg-muted/50"
                  >
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{t.id}</td>
                    <td className="py-2.5 pr-3 font-medium">{t.customerFirstName}</td>
                    <td className="py-2.5 pr-3">{t.customerLastName || '—'}</td>
                    <td className="py-2.5 pr-3 font-mono">{t.customerMobile || '—'}</td>
                    <td className="py-2.5 pr-3 font-semibold text-primary">{t.accountNumber}</td>
                    <td className="py-2.5 pr-3">{t.portfolioName}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={t.portfolioCategory === 'Vintage' ? 'warning' : 'info'}>
                        {t.portfolioCategory}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">{t.group || '—'}</td>
                    <td className="py-2.5 pr-3">{t.assignedToName}</td>
                    <td className="py-2.5 pr-3 font-mono">
                      {t.dueDate} {t.dueTime}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{t.dpCode}</td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={
                          t.status === 'Completed'
                            ? 'success'
                            : t.status === 'Broken'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {t.status}
                      </Badge>
                    </td>
                    <td className="max-w-[200px] truncate py-2.5 text-text-muted" title={t.remarks}>
                      {t.remarks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Row Detail Panel */}
      {selectedTask && (
        <Card className="space-y-4 border-primary/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-text">
                {selectedTask.taskType} Details — {selectedTask.accountNumber} ({selectedTask.customerFirstName}{' '}
                {selectedTask.customerLastName})
              </h3>
              <p className="text-xs text-text-muted">
                Submitted by {selectedTask.createdByName} on {selectedTask.createdAt.slice(0, 16).replace('T', ' ')}
                {isAdminReadOnly ? ' • Read-only (Admin cannot mutate employee tasks)' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setDrawerAccount(selectedTask.accountNumber)}>
                Open Account History
              </Button>
              {!isAdminReadOnly && (
                <Button size="sm" variant="outline" onClick={() => setSoftphoneOpen(true)}>
                  <Phone className="h-3.5 w-3.5" /> Call via Smart OB
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setSelectedTask(null)}>
                Close
              </Button>
            </div>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-border p-3">
              <p className="text-text-muted">Promised / Received</p>
              <p className="mt-1 font-semibold">
                {selectedTask.promisedAmount !== null ? formatCurrency(selectedTask.promisedAmount) : '—'} /{' '}
                {formatCurrency(selectedTask.receivedAmount)}
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-text-muted">DP Code &amp; Status</p>
              <p className="mt-1 font-semibold">
                {selectedTask.dpCode} • {selectedTask.status}
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-text-muted">Submitted Remarks</p>
              <p className="mt-1">{selectedTask.remarks}</p>
            </div>
          </div>

          {!isAdminReadOnly && (
            <div className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-muted">Reschedule Date</label>
                <input
                  type="date"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-muted">Time</label>
                <input
                  type="time"
                  value={rescheduleTime}
                  onChange={(e) => setRescheduleTime(e.target.value)}
                  className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5 text-xs"
                />
              </div>
              <div className="min-w-[200px] flex-1">
                <label className="mb-1 block text-[11px] font-medium text-text-muted">Remarks</label>
                <input
                  type="text"
                  value={updateRemarks}
                  onChange={(e) => setUpdateRemarks(e.target.value)}
                  className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
                />
              </div>
              <Button size="sm" variant="outline" onClick={() => void handleEmployeeTaskAction('Rescheduled')}>
                Reschedule
              </Button>
              <Button size="sm" onClick={() => void handleEmployeeTaskAction('Completed')}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Complete Task
              </Button>
            </div>
          )}
        </Card>
      )}

      <AccountDetailDrawer
        accountIdOrNumber={drawerAccount}
        onClose={() => setDrawerAccount(null)}
        onMutated={() => void loadTasks()}
      />
    </div>
  );
}
