import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CreditCard,
  FileText,
  History,
  MapPin,
  MessageSquarePlus,
  PhoneCall,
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
}

type TabKey = 'actions' | 'history' | 'ptp' | 'docs';

export function AccountDetailDrawer({
  accountIdOrNumber,
  onClose,
  onMutated,
}: AccountDetailDrawerProps) {
  const addToast = useUIStore((s) => s.addToast);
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

  return (
    <Drawer
      open={Boolean(accountIdOrNumber)}
      onClose={onClose}
      title={detail ? `${detail.account.accountNumber} — ${detail.account.customerName}` : 'Account Details'}
    >
      {loading || !detail ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          {/* Profile & Loan Summary */}
          <div className="rounded-xl border border-border bg-bg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <p className="text-sm font-bold text-text">{detail.account.customerName}</p>
                <p className="text-text-muted">
                  {detail.account.accountNumber} • {detail.account.crNumber}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="primary">{detail.account.disposition}</Badge>
                <Badge variant={detail.account.status === 'Settled' ? 'success' : detail.account.status === 'Escalated' || detail.account.status === 'Legal' ? 'danger' : 'info'}>
                  {detail.account.status}
                </Badge>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <p className="text-text-muted">Primary / Alt Phone</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <ClickToCallButton phone={detail.account.phone} accountId={detail.account.id} />
                  {detail.account.altPhone && (
                    <ClickToCallButton phone={detail.account.altPhone} accountId={detail.account.id} />
                  )}
                </div>
              </div>
              <div>
                <p className="text-text-muted">Location</p>
                <p className="flex items-center gap-1 font-medium text-text">
                  <MapPin className="h-3 w-3 text-primary" />
                  {detail.account.city}
                </p>
                <p className="truncate text-text-muted">{detail.account.address}</p>
              </div>
              <div>
                <p className="text-text-muted">Principal / Overdue</p>
                <p className="font-medium text-text">{formatCurrency(detail.account.principalAmount)}</p>
                <p className="font-bold text-danger">{formatCurrency(detail.account.overdueAmount)} overdue</p>
              </div>
              <div>
                <p className="text-text-muted">Bucket / Vintage</p>
                <p className="font-medium text-text">{detail.account.bucket}</p>
                <p className="text-text-muted">Vintage {detail.account.vintage} • {detail.account.dpd}d DPD</p>
              </div>
              <div>
                <p className="text-text-muted">Assigned Agent</p>
                <p className="font-medium text-text">{detail.account.agentName}</p>
              </div>
              <div>
                <p className="text-text-muted">Assigned FOS</p>
                <p className="font-medium text-text">{detail.account.fosName}</p>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 rounded-xl border border-border bg-bg p-1">
            {(
              [
                { id: 'actions', label: 'Actions' },
                { id: 'history', label: `Logs (${detail.callLogs.length + detail.notes.length})` },
                { id: 'ptp', label: `PTPs & Pay (${detail.ptpHistory.length + detail.payments.length})` },
                { id: 'docs', label: `Alloc & Docs` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`min-h-[34px] flex-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                  tab === t.id ? 'bg-primary text-primary-foreground' : 'text-text-secondary hover:text-text'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'actions' && (
            <div className="space-y-4">
              {/* Status & Reassign */}
              <div className="rounded-xl border border-border p-3.5 space-y-3">
                <p className="flex items-center gap-1.5 font-semibold text-text">
                  <UserCheck className="h-4 w-4 text-primary" /> Status &amp; Allocation
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Account status"
                    value={detail.account.status}
                    disabled={saving}
                    onChange={(e) =>
                      void runMutation('/status', 'PATCH', { status: e.target.value }, 'Status updated')
                    }
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                  >
                    <option value="Active">Active</option>
                    <option value="Settled">Settled</option>
                    <option value="Escalated">Escalated</option>
                    <option value="Legal">Legal</option>
                  </select>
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
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Reassign Agent"
                    value={assignAgentId}
                    onChange={(e) => setAssignAgentId(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                  >
                    {detail.agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        Agent: {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Reassign FOS"
                    value={assignFosId}
                    onChange={(e) => setAssignFosId(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                  >
                    {detail.fos.map((f) => (
                      <option key={f.id} value={f.id}>
                        FOS: {f.name}
                      </option>
                    ))}
                  </select>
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
                className="rounded-xl border border-border p-3.5 space-y-2.5"
              >
                <p className="flex items-center gap-1.5 font-semibold text-text">
                  <Calendar className="h-4 w-4 text-success-fg" /> Set Promise to Pay (PTP)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="date"
                    aria-label="PTP Date"
                    value={ptpDate}
                    onChange={(e) => setPtpDate(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
                    required
                  />
                  <input
                    type="number"
                    aria-label="PTP Amount"
                    placeholder="Amount"
                    value={ptpAmount}
                    onChange={(e) => setPtpAmount(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
                    required
                  />
                  <select
                    aria-label="PTP Mode"
                    value={ptpMode}
                    onChange={(e) => setPtpMode(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
                  >
                    <option value="UPI">UPI</option>
                    <option value="NEFT">NEFT</option>
                    <option value="Card">Card</option>
                    <option value="Cash">Cash</option>
                  </select>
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
                className="rounded-xl border border-border p-3.5 space-y-2.5"
              >
                <p className="flex items-center gap-1.5 font-semibold text-text">
                  <PhoneCall className="h-4 w-4 text-info-fg" /> Schedule Callback / Log Call
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Callback Date"
                    value={cbkDate}
                    onChange={(e) => setCbkDate(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Callback reason..."
                    value={cbkNotes}
                    onChange={(e) => setCbkNotes(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                  />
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
                className="rounded-xl border border-border p-3.5 space-y-2.5"
              >
                <p className="font-semibold text-text">Log Call Disposition</p>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    aria-label="Call Disposition"
                    value={callDisp}
                    onChange={(e) => setCallDisp(e.target.value as DispositionCode)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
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
                  <input
                    type="text"
                    placeholder="Call summary (optional)..."
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    className="col-span-2 min-h-[38px] rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm" className="w-full" disabled={saving}>
                  Log Call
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
                className="rounded-xl border border-border p-3.5 space-y-2.5"
              >
                <p className="flex items-center gap-1.5 font-semibold text-text">
                  <CreditCard className="h-4 w-4 text-success-fg" /> Record Payment
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    placeholder="Payment amount (₹)"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                    required
                  />
                  <select
                    aria-label="Payment Mode"
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as typeof payMode)}
                    className="min-h-[38px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
                  >
                    <option value="UPI">UPI</option>
                    <option value="NEFT">NEFT</option>
                    <option value="Card">Card</option>
                    <option value="Cash">Cash</option>
                    <option value="Cheque">Cheque</option>
                  </select>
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
                className="rounded-xl border border-border p-3.5 space-y-2.5"
              >
                <p className="flex items-center gap-1.5 font-semibold text-text">
                  <MessageSquarePlus className="h-4 w-4 text-primary" /> Add Account Note
                </p>
                <textarea
                  rows={2}
                  placeholder="Enter note..."
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="w-full rounded-lg border border-border bg-bg-surface p-2.5 text-xs"
                />
                <Button type="submit" variant="outline" size="sm" className="w-full" disabled={saving}>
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
                <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-text">
                  <FileText className="h-4 w-4" /> Documents
                </h3>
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
                        <span className="text-text-muted">{d.size}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
