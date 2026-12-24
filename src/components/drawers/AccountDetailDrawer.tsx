import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileText,
  History,
  MapPin,
  MessageSquarePlus,
  PhoneCall,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { Badge, Button, Drawer, Skeleton } from '@/components/ui/Primitives';
import { ClickToCallButton } from '@/components/telephony/ClickToCallButton';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { AccountDetailPayload, DispositionCode, DpCodeConfig } from '@/types';
import { formatCurrency, formatTimeAgo } from '@/lib/utils';

interface AccountDetailDrawerProps {
  accountIdOrNumber: string | null;
  onClose: () => void;
  onMutated?: () => void;
  portfolioExpired?: boolean;
}

type TabKey = 'actions' | 'customer' | 'product' | 'history' | 'ptp' | 'docs';

export function AccountDetailDrawer({
  accountIdOrNumber,
  onClose,
  onMutated,
  portfolioExpired = false,
}: AccountDetailDrawerProps) {
  const addToast = useUIStore((s) => s.addToast);
  const setAccountDetailOpen = useUIStore((s) => s.setAccountDetailOpen);
  const [detail, setDetail] = useState<AccountDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<TabKey>('actions');

  // Action states
  const [noteText, setNoteText] = useState('');
  const [ptpDate, setPtpDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [ptpAmount, setPtpAmount] = useState('');
  const [ptpMode, setPtpMode] = useState('UPI');
  const [cbkDate, setCbkDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [cbkNotes, setCbkNotes] = useState('');
  const [callDisp, setCallDisp] = useState<DispositionCode>('PTP');
  const [dpOptions, setDpOptions] = useState<DpCodeConfig[]>([]);

  useEffect(() => {
    apiFetch<{ dpCodes: DpCodeConfig[] }>('/portfolio-settings/dp-codes')
      .then((res) => setDpOptions(res.dpCodes.filter((d) => d.isActive)))
      .catch(() => {});
  }, []);
  const [callNotes, setCallNotes] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'UPI' | 'NEFT' | 'Card' | 'Cash' | 'Cheque'>('UPI');
  const [assignAgentId, setAssignAgentId] = useState('');
  const [assignFosId, setAssignFosId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!accountIdOrNumber) return;
    setLoading(true);
    try {
      const res = await apiFetch<AccountDetailPayload>(`/accounts/${encodeURIComponent(accountIdOrNumber)}`);
      setDetail(res);
      setAssignAgentId(res.account.agentId);
      setAssignFosId(res.account.fosId);
      setPtpAmount(String(res.account.ptpAmount || Math.round(res.account.overdueAmount * 0.5)));
    } catch (err) {
      addToast({
        title: 'Failed to load account',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [accountIdOrNumber, addToast]);

  useEffect(() => {
    if (accountIdOrNumber) {
      setTab('actions');
      void loadDetail();
    } else {
      setDetail(null);
    }
  }, [accountIdOrNumber, loadDetail]);

  useEffect(() => {
    if (!accountIdOrNumber) {
      setAccountDetailOpen(false);
      return;
    }
    setAccountDetailOpen(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      setAccountDetailOpen(false);
    };
  }, [accountIdOrNumber, onClose, setAccountDetailOpen]);

  const handleUploadDoc = async (file: File) => {
    if (!detail) return;
    setSaving(true);
    try {
      const sizeLabel =
        file.size >= 1024 * 1024
          ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(file.size / 1024))} KB`;
      const updated = await apiFetch<AccountDetailPayload>(
        `/accounts/${detail.account.id}/documents`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: file.name,
            type: file.type || 'Document',
            sizeLabel,
          }),
        },
      );
      setDetail(updated);
      addToast({ title: `Uploaded "${file.name}"`, variant: 'success' });
      onMutated?.();
    } catch (err) {
      addToast({
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    if (!detail) return;
    setSaving(true);
    try {
      const updated = await apiFetch<AccountDetailPayload>(
        `/accounts/${detail.account.id}/documents/${docId}`,
        { method: 'DELETE' },
      );
      setDetail(updated);
      addToast({ title: 'Document removed', variant: 'success' });
      onMutated?.();
    } catch (err) {
      addToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!detail) return;
    if (!window.confirm(`Delete account ${detail.account.accountNumber}?`)) return;
    setSaving(true);
    try {
      await apiFetch(`/accounts/${detail.account.id}`, { method: 'DELETE' });
      addToast({ title: 'Account deleted', variant: 'success' });
      onMutated?.();
      onClose();
    } catch (err) {
      addToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const runMutation = async (path: string, method: 'POST' | 'PATCH', body: unknown, successTitle: string) => {
    if (!detail) return;
    setSaving(true);
    try {
      const updated = await apiFetch<AccountDetailPayload>(`/accounts/${detail.account.id}${path}`, {
        method,
        body: JSON.stringify(body),
      });
      setDetail(updated);
      addToast({ title: successTitle, variant: 'success' });
      onMutated?.();
    } catch (err) {
      addToast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!accountIdOrNumber) return null;

  const titleText = detail ? `${detail.account.accountNumber} — ${detail.account.customerName}` : 'Account Details';
  const mainBodySlot = typeof document !== 'undefined' ? document.getElementById('solvance-main-detail-slot') : null;

  const workspaceContent =
    loading || !detail ? (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Skeleton className="h-72 lg:col-span-4" />
          <Skeleton className="h-72 lg:col-span-8" />
        </div>
      </div>
    ) : (
      <div className="space-y-5 text-xs">
          {/* Full-width Profile & Summary Header */}
          <div className="rounded-xl border border-border bg-bg-surface p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="text-base font-bold text-text">{detail.account.customerName}</p>
                <p className="text-text-muted">
                  Account: <span className="font-mono font-medium text-text">{detail.account.accountNumber}</span> • CR:{' '}
                  <span className="font-mono">{detail.account.crNumber}</span>
                  {detail.account.campaign ? ` • Portfolio/Campaign: ${detail.account.campaign}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="primary">{detail.account.disposition || 'NC'}</Badge>
                <Badge variant={detail.account.status === 'Settled' ? 'success' : detail.account.status === 'Escalated' || detail.account.status === 'Legal' ? 'danger' : 'info'}>
                  {detail.account.status}
                </Badge>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <p className="text-text-muted">Primary / Alt Phone</p>
                {portfolioExpired ? (
                  <div className="mt-1 space-y-1">
                    <p className="font-mono text-xs text-text">{detail.account.phone || 'Not Available'}</p>
                    <p className="text-[11px] text-amber-700">Calling disabled — portfolio expired</p>
                  </div>
                ) : (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {(detail.account.hasPhone || detail.account.phone) && (
                      <ClickToCallButton
                        phone={detail.account.phone || 'Masked'}
                        accountId={detail.account.id}
                        contactType="primary"
                        disabled={detail.callingPermissions?.clickToCall === false}
                      />
                    )}
                    {(detail.account.hasAltPhone || detail.account.altPhone) &&
                      detail.account.altPhone !== detail.account.phone && (
                        <ClickToCallButton
                          phone={detail.account.altPhone || 'Alt Masked'}
                          accountId={detail.account.id}
                          contactType="alt"
                          disabled={detail.callingPermissions?.clickToCallAlt === false}
                        />
                      )}
                    {!detail.account.hasPhone && !detail.account.phone && (
                      <span className="text-text-muted">Not Available</span>
                    )}
                  </div>
                )}
              </div>
              <div>
                <p className="text-text-muted">Location</p>
                <p className="mt-1 flex items-center gap-1 font-medium text-text">
                  <MapPin className="h-3.5 w-3.5 text-primary" />
                  {detail.account.city || 'Not provided'}
                </p>
                <p className="truncate text-text-muted">{detail.account.address || 'No address'}</p>
              </div>
              <div>
                <p className="text-text-muted">Principal / Overdue</p>
                <p className="mt-1 font-medium text-text">{formatCurrency(detail.account.principalAmount)}</p>
                <p className="font-bold text-danger">{formatCurrency(detail.account.overdueAmount)} overdue</p>
              </div>
              <div>
                <p className="text-text-muted">Bucket / Vintage</p>
                <p className="mt-1 font-medium text-text">{detail.account.bucket}</p>
                <p className="text-text-muted">Vintage {detail.account.vintage} • {detail.account.dpd}d DPD</p>
              </div>
              <div>
                <p className="text-text-muted">Assigned Agent</p>
                <p className={`mt-1 font-medium ${detail.account.agentName && detail.account.agentName !== 'Unassigned' ? 'text-text' : 'text-warning-fg'}`}>
                  {detail.account.agentName || 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="text-text-muted">Assigned FOS</p>
                <p className={`mt-1 font-medium ${detail.account.fosName && detail.account.fosName !== 'Unassigned' ? 'text-text' : 'text-warning-fg'}`}>
                  {detail.account.fosName || 'Unassigned'}
                </p>
              </div>
            </div>
          </div>

          {/* 2-Column Workspace */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Sidebar: Field Completion Checklist */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-xl border border-border bg-bg-surface p-4 space-y-3">
                <p className="text-sm font-semibold text-text">Account Field &amp; Workflow Checklist</p>
                <div className="space-y-2">
                  {[
                    {
                      label: 'Primary Mobile Number',
                      done: Boolean(detail.account.phone),
                      value: detail.account.phone ? 'Verified / Present' : 'Missing',
                    },
                    {
                      label: 'Assigned Agent',
                      done: Boolean(detail.account.agentId && detail.account.agentName && detail.account.agentName !== 'Unassigned'),
                      value: detail.account.agentName && detail.account.agentName !== 'Unassigned' ? detail.account.agentName : 'Pending assignment',
                    },
                    {
                      label: 'Assigned FOS (Field Officer)',
                      done: Boolean(detail.account.fosId && detail.account.fosName && detail.account.fosName !== 'Unassigned'),
                      value: detail.account.fosName && detail.account.fosName !== 'Unassigned' ? detail.account.fosName : 'Pending assignment',
                    },
                    {
                      label: 'Call / Disposition Logged',
                      done: detail.callLogs.length > 0 || (Boolean(detail.account.disposition) && detail.account.disposition !== 'NC'),
                      value: detail.callLogs.length > 0 ? `${detail.callLogs.length} call(s) • ${detail.account.disposition}` : `Current: ${detail.account.disposition || 'NC'}`,
                    },
                    {
                      label: 'PTP / Follow-up Scheduled',
                      done: detail.ptpHistory.length > 0 || Boolean(detail.account.ptpAmount && detail.account.ptpAmount > 0),
                      value: detail.ptpHistory.length > 0 ? `${detail.ptpHistory.length} PTP(s) logged` : 'No PTP set yet',
                    },
                    {
                      label: 'Payment Recorded',
                      done: detail.payments.length > 0,
                      value: detail.payments.length > 0 ? `${detail.payments.length} payment(s)` : 'No payments yet',
                    },
                    {
                      label: 'Account Notes',
                      done: detail.notes.length > 0,
                      value: detail.notes.length > 0 ? `${detail.notes.length} note(s)` : 'No notes yet',
                    },
                    {
                      label: 'Documents Attached',
                      done: detail.documents.length > 0,
                      value: detail.documents.length > 0 ? `${detail.documents.length} file(s)` : 'None uploaded',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between rounded-lg border border-border bg-bg px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {item.done ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success-fg" />
                        ) : (
                          <AlertCircle className="h-4 w-4 shrink-0 text-warning-fg" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-text truncate">{item.label}</p>
                          <p className="text-[11px] text-text-muted truncate">{item.value}</p>
                        </div>
                      </div>
                      <Badge variant={item.done ? 'success' : 'warning'}>
                        {item.done ? 'Completed' : 'Pending'}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Main Area: Tabs & Spacious Action Forms */}
            <div className="lg:col-span-8 space-y-4">
              {/* Tabs */}
              <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-bg-surface p-1">
                {(
                  [
                    { id: 'actions', label: 'Overview & Actions' },
                    { id: 'customer', label: 'Customer Details' },
                    { id: 'product', label: 'Product & Loan' },
                    { id: 'history', label: `Call History (${detail.callLogs.length + detail.notes.length})` },
                    { id: 'ptp', label: `PTP & Pay (${detail.ptpHistory.length + detail.payments.length})` },
                    { id: 'docs', label: `Alloc & Docs` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`min-h-[36px] flex-1 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                      tab === t.id ? 'bg-primary text-primary-foreground' : 'text-text-secondary hover:text-text'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {tab === 'customer' && (
                <div className="rounded-xl border border-border bg-bg-surface p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-text">Customer Profile</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      ['Customer Name', detail.account.customerName],
                      ['Account Number', detail.account.accountNumber],
                      ['Customer Reference ID', detail.account.crNumber],
                      ['Primary Mobile', detail.account.phone || (detail.account.hasPhone ? 'Masked (Click-to-Call enabled)' : '')],
                      ['Alternate Mobile', detail.account.altPhone || (detail.account.hasAltPhone ? 'Masked' : '')],
                      ['Email Address', detail.account.email],
                      ['Residential Address', detail.account.address],
                      ['City', detail.account.city],
                      ['State', detail.account.state],
                      ['PIN Code', detail.account.pincode],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="rounded-lg border border-border bg-bg p-2.5">
                        <p className="text-[11px] text-text-muted">{label}</p>
                        <p className="mt-0.5 font-medium text-text">{val || 'Not Available'}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'product' && (
                <div className="rounded-xl border border-border bg-bg-surface p-4 space-y-4">
                  <h3 className="text-sm font-semibold text-text">Product &amp; Loan Details</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      ['Product Name', detail.account.productName || detail.account.product],
                      ['Product Type', detail.account.productType],
                      ['Loan Type', detail.account.loanType],
                      ['Loan Account Number', detail.account.loanAccountNumber || detail.account.accountNumber],
                      ['Lending Institution', detail.account.lenderName],
                      ['Loan Amount', detail.account.loanAmount ? formatCurrency(detail.account.loanAmount) : ''],
                      ['Principal Outstanding', formatCurrency(detail.account.principalAmount)],
                      ['Total Outstanding', formatCurrency(detail.account.outstanding ?? detail.account.principalAmount)],
                      ['Overdue Amount', formatCurrency(detail.account.overdueAmount)],
                      ['EMI Amount', detail.account.emiAmount ? formatCurrency(detail.account.emiAmount) : ''],
                      ['EMI Due Date', detail.account.dueDate],
                      ['DPD', `${detail.account.dpd} days`],
                      ['Bucket', detail.account.bucket],
                      ['Vintage', detail.account.vintage],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="rounded-lg border border-border bg-bg p-2.5">
                        <p className="text-[11px] text-text-muted">{label}</p>
                        <p className="mt-0.5 font-medium text-text">{val || 'Not Available'}</p>
                      </div>
                    ))}
                  </div>
                  {detail.account.extraJson && Object.keys(detail.account.extraJson).length > 0 && (
                    <div className="space-y-2 border-t border-border pt-3">
                      <h4 className="text-xs font-semibold text-text">Portfolio Custom Fields</h4>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {Object.entries(detail.account.extraJson).map(([k, v]) => (
                          <div key={k} className="rounded-lg border border-border bg-bg p-2">
                            <p className="text-[11px] text-text-muted">{k}</p>
                            <p className="font-medium text-text">{v !== null && v !== '' ? String(v) : 'Not Available'}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'actions' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Status & Reassign */}
                  <div className="rounded-xl border border-border bg-bg-surface p-4 space-y-3 md:col-span-2">
                    <p className="flex items-center gap-1.5 font-semibold text-text">
                      <UserCheck className="h-4 w-4 text-primary" /> Status &amp; Allocation
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-text-muted">Account Status</label>
                        <select
                          aria-label="Account status"
                          value={detail.account.status}
                          disabled={saving}
                          onChange={(e) =>
                            void runMutation('/status', 'PATCH', { status: e.target.value }, 'Status updated')
                          }
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5 text-xs"
                        >
                          <option value="Active">Active</option>
                          <option value="Settled">Settled</option>
                          <option value="Escalated">Escalated</option>
                          <option value="Legal">Legal</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-text-muted">Assigned Agent</label>
                        <select
                          aria-label="Reassign Agent"
                          value={assignAgentId}
                          onChange={(e) => setAssignAgentId(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5 text-xs"
                        >
                          <option value="">-- Unassigned (Select Agent) --</option>
                          {detail.agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-text-muted">Assigned FOS</label>
                        <select
                          aria-label="Reassign FOS"
                          value={assignFosId}
                          onChange={(e) => setAssignFosId(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5 text-xs"
                        >
                          <option value="">-- Unassigned (Select FOS) --</option>
                          {detail.fos.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={saving}
                        onClick={() =>
                          void runMutation(
                            '/assign',
                            'PATCH',
                            { agentId: assignAgentId, fosId: assignFosId },
                            'Account reassigned',
                          )
                        }
                      >
                        Save Reassign
                      </Button>
                    </div>
                  </div>

                  {/* Set PTP */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runMutation(
                        '/ptp',
                        'POST',
                        { date: ptpDate, amount: Number(ptpAmount), mode: ptpMode },
                        'PTP commitment saved',
                      );
                    }}
                    className="rounded-xl border border-border bg-bg-surface p-4 space-y-3"
                  >
                    <p className="flex items-center gap-1.5 font-semibold text-text">
                      <Calendar className="h-4 w-4 text-success-fg" /> Set Promise to Pay (PTP)
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Date</label>
                        <input
                          type="date"
                          aria-label="PTP Date"
                          value={ptpDate}
                          onChange={(e) => setPtpDate(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2 text-xs"
                          required
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Amount (₹)</label>
                        <input
                          type="number"
                          aria-label="PTP Amount"
                          placeholder="Amount"
                          value={ptpAmount}
                          onChange={(e) => setPtpAmount(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2 text-xs"
                          required
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Mode</label>
                        <select
                          aria-label="PTP Mode"
                          value={ptpMode}
                          onChange={(e) => setPtpMode(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2 text-xs"
                        >
                          <option value="UPI">UPI</option>
                          <option value="NEFT">NEFT</option>
                          <option value="Card">Card</option>
                          <option value="Cash">Cash</option>
                        </select>
                      </div>
                    </div>
                    <Button type="submit" size="sm" className="w-full" disabled={saving}>
                      Save PTP
                    </Button>
                  </form>

                  {/* Schedule Callback */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runMutation(
                        '/callback',
                        'POST',
                        { date: cbkDate, notes: cbkNotes || 'Customer requested callback' },
                        'Callback scheduled',
                      );
                      setCbkNotes('');
                    }}
                    className="rounded-xl border border-border bg-bg-surface p-4 space-y-3"
                  >
                    <p className="flex items-center gap-1.5 font-semibold text-text">
                      <PhoneCall className="h-4 w-4 text-info-fg" /> Schedule Callback
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Callback Date</label>
                        <input
                          type="date"
                          aria-label="Callback Date"
                          value={cbkDate}
                          onChange={(e) => setCbkDate(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Reason</label>
                        <input
                          type="text"
                          placeholder="Callback reason..."
                          value={cbkNotes}
                          onChange={(e) => setCbkNotes(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5 text-xs"
                        />
                      </div>
                    </div>
                    <Button type="submit" variant="outline" size="sm" className="w-full" disabled={saving}>
                      Schedule Callback
                    </Button>
                  </form>

                  {/* Log Call Disposition */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runMutation(
                        '/call-log',
                        'POST',
                        { disposition: callDisp, durationSec: 145, notes: callNotes.trim() || `Logged ${callDisp}` },
                        'Call disposition logged',
                      );
                      setCallNotes('');
                    }}
                    className="rounded-xl border border-border bg-bg-surface p-4 space-y-3"
                  >
                    <p className="font-semibold text-text">Log Call Disposition</p>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Disposition</label>
                        <select
                          aria-label="Call Disposition"
                          value={callDisp}
                          onChange={(e) => setCallDisp(e.target.value as DispositionCode)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2 text-xs"
                        >
                          {(dpOptions.length > 0
                            ? dpOptions.map((d) => ({ code: d.code, label: `${d.code} — ${d.label}` }))
                            : (['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'] as const).map((d) => ({
                                code: d,
                                label: d,
                              }))
                          ).map((d) => (
                            <option key={d.code} value={d.code}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <label className="mb-1 block text-[11px] text-text-muted">Call Summary</label>
                        <input
                          type="text"
                          placeholder="Call summary (optional)..."
                          value={callNotes}
                          onChange={(e) => setCallNotes(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5 text-xs"
                        />
                      </div>
                    </div>
                    <Button type="submit" variant="secondary" size="sm" className="w-full" disabled={saving || portfolioExpired}>
                      {portfolioExpired ? 'Feedback Disabled (Portfolio Expired)' : 'Log Call'}
                    </Button>
                  </form>

                  {/* Record Payment */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!payAmount) return;
                      void runMutation(
                        '/payment',
                        'POST',
                        { amount: Number(payAmount), mode: payMode },
                        'Payment recorded',
                      );
                      setPayAmount('');
                    }}
                    className="rounded-xl border border-border bg-bg-surface p-4 space-y-3"
                  >
                    <p className="flex items-center gap-1.5 font-semibold text-text">
                      <CreditCard className="h-4 w-4 text-success-fg" /> Record Payment
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Amount (₹)</label>
                        <input
                          type="number"
                          placeholder="Payment amount (₹)"
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5 text-xs"
                          required
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-text-muted">Mode</label>
                        <select
                          aria-label="Payment Mode"
                          value={payMode}
                          onChange={(e) => setPayMode(e.target.value as typeof payMode)}
                          className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2 text-xs"
                        >
                          <option value="UPI">UPI</option>
                          <option value="NEFT">NEFT</option>
                          <option value="Card">Card</option>
                          <option value="Cash">Cash</option>
                          <option value="Cheque">Cheque</option>
                        </select>
                      </div>
                    </div>
                    <Button type="submit" size="sm" className="w-full" disabled={saving}>
                      Record Payment
                    </Button>
                  </form>

                  {/* Add Note */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (noteText.trim().length < 2) return;
                      void runMutation('/notes', 'POST', { content: noteText.trim() }, 'Note added');
                      setNoteText('');
                    }}
                    className="rounded-xl border border-border bg-bg-surface p-4 space-y-3 md:col-span-2"
                  >
                    <p className="flex items-center gap-1.5 font-semibold text-text">
                      <MessageSquarePlus className="h-4 w-4 text-primary" /> Add Account Note
                    </p>
                    <textarea
                      rows={2}
                      placeholder="Enter note..."
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      className="w-full rounded-lg border border-border bg-bg p-2.5 text-xs"
                    />
                    <Button type="submit" variant="outline" size="sm" disabled={saving}>
                      Add Note
                    </Button>
                  </form>
                </div>
              )}

          {tab === 'history' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 font-semibold text-text">Notes ({detail.notes.length})</h3>
                <div className="space-y-2">
                  {detail.notes.length === 0 ? (
                    <p className="text-text-muted">No notes yet.</p>
                  ) : (
                    detail.notes.map((n) => (
                      <div key={n.id} className="rounded-lg border border-border p-2.5">
                        <div className="flex justify-between font-medium">
                          <span>{n.author}</span>
                          <span className="text-text-muted">{formatTimeAgo(n.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-text-secondary">{n.content}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-semibold text-text">Call Logs ({detail.callLogs.length})</h3>
                <div className="space-y-2">
                  {detail.callLogs.map((c) => (
                    <div key={c.id} className="rounded-lg border border-border p-2.5">
                      <div className="flex items-center justify-between">
                        <Badge variant="info">{c.disposition}</Badge>
                        <span className="text-text-muted">{c.durationSec}s • {formatTimeAgo(c.calledAt)}</span>
                      </div>
                      <p className="mt-1 text-text-secondary">{c.notes}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-text">
                  <History className="h-4 w-4" /> Activity Timeline
                </h3>
                <div className="space-y-2">
                  {detail.history.map((h) => (
                    <div key={h.id} className="rounded-lg border border-border p-2.5">
                      <div className="flex justify-between font-medium">
                        <span>{h.type}</span>
                        <span className="text-text-muted">{formatTimeAgo(h.timestamp)}</span>
                      </div>
                      <p className="mt-1 text-text-secondary">{h.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'ptp' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 font-semibold text-text">PTP &amp; Callback History ({detail.ptpHistory.length})</h3>
                <div className="space-y-2">
                  {detail.ptpHistory.length === 0 ? (
                    <p className="text-text-muted">No PTP/CBK records.</p>
                  ) : (
                    detail.ptpHistory.map((p) => (
                      <div key={p.id} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                        <div>
                          <span className="font-semibold">{p.type}</span> • {p.mode}
                          <p className="text-text-muted">Due {p.promisedDate} by {p.createdBy}</p>
                        </div>
                        <div className="text-right">
                          {p.amount > 0 && <p className="font-bold">{formatCurrency(p.amount)}</p>}
                          <Badge variant={p.status === 'Broken' ? 'danger' : 'success'}>{p.status}</Badge>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-semibold text-text">Payment History ({detail.payments.length})</h3>
                <div className="space-y-2">
                  {detail.payments.length === 0 ? (
                    <p className="text-text-muted">No payments recorded.</p>
                  ) : (
                    detail.payments.map((pay) => (
                      <div key={pay.id} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                        <div>
                          <p className="font-semibold">{pay.receiptNo}</p>
                          <p className="text-text-muted">{pay.mode} • {pay.collectedBy}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-success-fg">{formatCurrency(pay.amount)}</p>
                          <Badge variant="success">{pay.status}</Badge>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'docs' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 font-semibold text-text">Allocation History</h3>
                <div className="space-y-2">
                  {detail.allocationHistory.map((al) => (
                    <div key={al.id} className="rounded-lg border border-border p-2.5">
                      <p className="font-medium">
                        {al.role}: {al.assignedTo}
                      </p>
                      <p className="text-text-muted">
                        By {al.assignedBy} • {formatTimeAgo(al.assignedAt)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 font-semibold text-text">
                    <FileText className="h-4 w-4" /> Documents
                  </h3>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-primary/30 bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/15">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload File</span>
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadDoc(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <div className="space-y-2">
                  {detail.documents.length === 0 ? (
                    <p className="text-text-muted">No documents attached.</p>
                  ) : (
                    detail.documents.map((d) => (
                      <div key={d.id} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                        <div>
                          <p className="font-medium text-primary">{d.name}</p>
                          <p className="text-text-muted">{d.type} • {d.uploadedAt}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-text-muted">{d.size}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${d.name}`}
                            onClick={() => void handleDeleteDoc(d.id)}
                            className="rounded p-1 text-danger-fg hover:bg-danger-soft"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="border-t border-border pt-3 flex justify-end">
                <Button variant="danger" size="sm" onClick={() => void handleDeleteAccount()} disabled={saving}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Account
                </Button>
              </div>
            </div>
          )}
            </div>
          </div>
        </div>
    );

  if (mainBodySlot) {
    return createPortal(
      <div className="space-y-5">
        <div className="space-y-2 border-b border-border pb-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-primary/80 bg-primary/5 px-3.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to List (Esc)
          </button>
          <div>
            <p className="text-xs text-text-muted">Account Workspace / Details</p>
            <h1 className="text-lg font-bold text-text">{titleText}</h1>
          </div>
        </div>
        {workspaceContent}
      </div>,
      mainBodySlot,
    );
  }

  return (
    <Drawer open={Boolean(accountIdOrNumber)} onClose={onClose} fullScreen title={titleText}>
      {workspaceContent}
    </Drawer>
  );
}
