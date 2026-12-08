import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileSpreadsheet, Lock, Upload, X } from 'lucide-react';
import { Badge, Button } from '@/components/ui/Primitives';
import { apiFetch, API_BASE } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { PortfolioConfig } from '@/types';

export function ModalShell({
  open,
  title,
  onClose,
  maxWidth = 'max-w-lg',
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const headingId = `modal-title-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className={`max-h-[90vh] w-full ${maxWidth} overflow-y-auto rounded-2xl border border-border bg-bg-surface p-5 text-text shadow-2xl`}>
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h3 id={headingId} className="text-base font-bold text-text">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-bg-muted focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function UploadAllocationsModal({
  open,
  onClose,
  portfolios,
  onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  portfolios: PortfolioConfig[];
  onUploaded: () => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const token = useAuthStore((s) => s.token);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [portfolioId, setPortfolioId] = useState('');
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update' | 'reject'>('skip');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    successRows: number;
    failedRows: number;
    errors: { row: number; accountNo?: string; message: string }[];
  } | null>(null);

  const handleFile = async (file: File) => {
    setResult(null);
    setFileName(file.name);
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    setRows(parsed);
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

  const submitUpload = async () => {
    if (!rows.length) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        batch: {
          successRows: number;
          failedRows: number;
          errors: { row: number; accountNo?: string; message: string }[];
        };
      }>('/allocations/upload', {
        method: 'POST',
        body: JSON.stringify({
          fileName: fileName || 'allocations.xlsx',
          portfolioId: portfolioId || null,
          duplicateMode,
          rows,
        }),
      });
      setResult(res.batch);
      addToast({
        title: `Uploaded ${res.batch.successRows} rows`,
        description: res.batch.failedRows ? `${res.batch.failedRows} rows failed validation` : undefined,
        variant: res.batch.failedRows ? 'warning' : 'success',
      });
      onUploaded();
    } catch (err) {
      addToast({ title: 'Upload failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const downloadErrors = () => {
    if (!result?.errors.length) return;
    const csv = ['row,account_no,message', ...result.errors.map((e) => `${e.row},"${e.accountNo || ''}","${e.message}"`)].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'upload-errors.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalShell open={open} title="Upload Allocation Data (.xlsx / .csv)" onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-bg-muted/40 p-3">
          <span>Download the standard template before uploading.</span>
          <Button size="sm" variant="outline" onClick={() => void downloadTemplate()}>
            <Download className="h-3.5 w-3.5" /> Download Template
          </Button>
        </div>

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-bg-muted/20 p-6 text-center hover:border-primary">
          <Upload className="mb-2 h-6 w-6 text-primary" />
          <span className="font-semibold text-text">{fileName || 'Click or drop .xlsx / .csv file here'}</span>
          <span className="mt-1 text-[11px] text-text-muted">Mandatory: account_no, customer_name, mobile, allocation_date</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-text-secondary">Target Portfolio</label>
            <select
              value={portfolioId}
              onChange={(e) => setPortfolioId(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
            >
              <option value="">Use file portfolio_id / Default</option>
              {portfolios.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-secondary">Duplicate account_no handling</label>
            <select
              value={duplicateMode}
              onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'update' | 'reject')}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
            >
              <option value="skip">Skip duplicates</option>
              <option value="update">Update existing</option>
              <option value="reject">Reject duplicates</option>
            </select>
          </div>
        </div>

        {rows.length > 0 && (
          <div className="rounded-xl border border-border p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold">
                <FileSpreadsheet className="h-4 w-4 text-primary" /> Preview ({rows.length} rows detected)
              </span>
              <Badge variant="info">Ready</Badge>
            </div>
            <div className="max-h-36 overflow-auto text-[11px] text-text-secondary">
              {rows.slice(0, 5).map((r, i) => (
                <div key={i} className="border-b border-border/50 py-1">
                  #{i + 1}: {String(r.account_no ?? r.accountNumber ?? '—')} • {String(r.customer_name ?? r.customerName ?? '—')} • {String(r.mobile ?? r.phone ?? '—')}
                </div>
              ))}
            </div>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-border bg-bg-muted/40 p-3">
            <p className="font-semibold text-text">
              Result: <span className="text-success-fg">{result.successRows} imported</span> •{' '}
              <span className="text-danger-fg">{result.failedRows} failed</span>
            </p>
            {result.errors.length > 0 && (
              <Button size="sm" variant="outline" className="mt-2" onClick={downloadErrors}>
                <Download className="h-3.5 w-3.5" /> Download Error Report
              </Button>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={() => void submitUpload()} disabled={busy || rows.length === 0}>
            {busy ? 'Uploading...' : `Import ${rows.length} Rows`}
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}

export function FeedbackModal({
  open,
  allocationId,
  customerName,
  onClose,
  onSaved,
}: {
  open: boolean;
  allocationId: string | null;
  customerName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const [callStatus, setCallStatus] = useState('Connected');
  const [disposition, setDisposition] = useState('PTP');
  const [remarks, setRemarks] = useState('');
  const [ptpDate, setPtpDate] = useState('');
  const [ptpAmount, setPtpAmount] = useState('');
  const [nextFollowupAt, setNextFollowupAt] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocationId) return;
    setBusy(true);
    try {
      await apiFetch(`/allocations/${allocationId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          callStatus,
          disposition,
          remarks,
          ptpDate: ptpDate || null,
          ptpAmount: ptpAmount ? Number(ptpAmount) : null,
          nextFollowupAt: nextFollowupAt || ptpDate || null,
        }),
      });
      addToast({ title: 'Feedback saved', variant: 'success' });
      setRemarks('');
      onSaved();
      onClose();
    } catch (err) {
      addToast({ title: 'Failed to save feedback', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title={`Add Feedback — ${customerName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium">Call Status</label>
            <select value={callStatus} onChange={(e) => setCallStatus(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
              <option value="Connected">Connected</option>
              <option value="Ringing / No Answer">Ringing / No Answer</option>
              <option value="Busy">Busy</option>
              <option value="Switched Off">Switched Off</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium">Disposition</label>
            <select value={disposition} onChange={(e) => setDisposition(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
              {['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'].map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block font-medium">PTP Date</label>
            <input type="date" value={ptpDate} onChange={(e) => setPtpDate(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">PTP Amount (₹)</label>
            <input type="number" min="0" value={ptpAmount} onChange={(e) => setPtpAmount(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Next Follow-up</label>
            <input type="date" value={nextFollowupAt} onChange={(e) => setNextFollowupAt(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
        </div>
        <div>
          <label className="mb-1 block font-medium">Remarks *</label>
          <textarea required rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Customer conversation notes..." className="w-full rounded-lg border border-border bg-bg-surface p-2" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save Feedback'}</Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function RequestOlderDataModal({
  open,
  onClose,
  portfolios,
  defaultRequestType = 'OLD_DATA',
  defaultPortfolioId = '',
}: {
  open: boolean;
  onClose: () => void;
  portfolios: PortfolioConfig[];
  defaultRequestType?: 'OLD_DATA' | 'EXPIRY_EXTENSION';
  defaultPortfolioId?: string;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const [requestType, setRequestType] = useState<'OLD_DATA' | 'EXPIRY_EXTENSION'>(defaultRequestType);
  const [portfolioId, setPortfolioId] = useState(defaultPortfolioId);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [requestedExpiryDate, setRequestedExpiryDate] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setRequestType(defaultRequestType);
      setPortfolioId(defaultPortfolioId);
    }
  }, [open, defaultRequestType, defaultPortfolioId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/data-requests', {
        method: 'POST',
        body: JSON.stringify(
          requestType === 'EXPIRY_EXTENSION'
            ? {
                requestType: 'EXPIRY_EXTENSION',
                portfolioId,
                requestedExpiryDate: requestedExpiryDate || null,
                reason,
              }
            : {
                requestType: 'OLD_DATA',
                portfolioId: portfolioId || null,
                dateFrom,
                dateTo,
                reason,
              },
        ),
      });
      addToast({
        title: requestType === 'EXPIRY_EXTENSION' ? 'Expiry extension request submitted to Super Admin' : 'Data request submitted to Super Admin',
        variant: 'success',
      });
      setReason('');
      onClose();
    } catch (err) {
      addToast({ title: 'Request failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      title={requestType === 'EXPIRY_EXTENSION' ? 'Request Portfolio Expiry Extension' : 'Request Older Archived Data'}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-bg-app p-1">
          <button
            type="button"
            onClick={() => setRequestType('OLD_DATA')}
            className={`rounded-md py-1.5 font-medium transition ${
              requestType === 'OLD_DATA' ? 'bg-bg-surface text-text-main shadow-sm' : 'text-text-muted'
            }`}
          >
            Older Data (&gt;6 months)
          </button>
          <button
            type="button"
            onClick={() => setRequestType('EXPIRY_EXTENSION')}
            className={`rounded-md py-1.5 font-medium transition ${
              requestType === 'EXPIRY_EXTENSION' ? 'bg-bg-surface text-text-main shadow-sm' : 'text-text-muted'
            }`}
          >
            Expiry Extension
          </button>
        </div>

        <p className="text-text-muted">
          {requestType === 'EXPIRY_EXTENSION'
            ? 'Request Super Admin approval to extend an expired or expiring portfolio so Employees and write actions can resume.'
            : 'Request Super Admin access to allocations older than your 6-month rolling window.'}
        </p>
        <div>
          <label className="mb-1 block font-medium">
            Portfolio {requestType === 'EXPIRY_EXTENSION' ? '*' : ''}
          </label>
          <select
            required={requestType === 'EXPIRY_EXTENSION'}
            value={portfolioId}
            onChange={(e) => setPortfolioId(e.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2"
          >
            <option value="">{requestType === 'EXPIRY_EXTENSION' ? 'Select Portfolio...' : 'All Portfolios'}</option>
            {portfolios.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.isExpired ? ' (EXPIRED)' : ''}
              </option>
            ))}
          </select>
        </div>

        {requestType === 'EXPIRY_EXTENSION' ? (
          <div>
            <label className="mb-1 block font-medium">Requested New Expiry Date *</label>
            <input
              type="date"
              required
              value={requestedExpiryDate}
              onChange={(e) => setRequestedExpiryDate(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2"
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium">Date From *</label>
              <input type="date" required value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
            </div>
            <div>
              <label className="mb-1 block font-medium">Date To *</label>
              <input type="date" required value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block font-medium">Business Reason *</label>
          <textarea required minLength={5} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Audit reconciliation / campaign extension..." className="w-full rounded-lg border border-border bg-bg-surface p-2" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Submitting...' : 'Submit Request'}</Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function ManageWindowModal({
  open,
  onClose,
  portfolios,
  agencies,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  portfolios: PortfolioConfig[];
  agencies: { id: string; agencyName: string }[];
  onSaved: () => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const [scope, setScope] = useState<'GLOBAL' | 'PORTFOLIO' | 'AGENCY'>('GLOBAL');
  const [scopeId, setScopeId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [locked, setLocked] = useState(true);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/allocation-windows', {
        method: 'PUT',
        body: JSON.stringify({ scope, scopeId: scope === 'GLOBAL' ? null : scopeId || null, dateFrom, dateTo, locked }),
      });
      addToast({ title: 'Allocation date window updated', variant: 'success' });
      onSaved();
      onClose();
    } catch (err) {
      addToast({ title: 'Failed to update window', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title="Manage Date Window" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium">Scope</label>
            <select value={scope} onChange={(e) => { setScope(e.target.value as 'GLOBAL' | 'PORTFOLIO' | 'AGENCY'); setScopeId(''); }} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
              <option value="GLOBAL">Global (All)</option>
              <option value="PORTFOLIO">Portfolio</option>
              <option value="AGENCY">Agency</option>
            </select>
          </div>
          {scope !== 'GLOBAL' && (
            <div>
              <label className="mb-1 block font-medium">Target {scope === 'PORTFOLIO' ? 'Portfolio' : 'Agency'}</label>
              <select required value={scopeId} onChange={(e) => setScopeId(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
                <option value="">Select...</option>
                {scope === 'PORTFOLIO'
                  ? portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)
                  : agencies.map((a) => <option key={a.id} value={a.id}>{a.agencyName}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium">Date From *</label>
            <input type="date" required value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Date To *</label>
            <input type="date" required value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
          <Lock className="h-3.5 w-3.5 text-text-muted" />
          <span>Lock window for Agency &amp; Employee date pickers</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save Window'}</Button>
        </div>
      </form>
    </ModalShell>
  );
}
