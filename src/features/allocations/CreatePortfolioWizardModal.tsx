import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/Primitives';
import { apiFetch, API_BASE } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { PortfolioConfig } from '@/types';
import { ModalShell } from './AllocationModals';

function getTodayIstIso(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysIst(days: number): string {
  return new Date(Date.now() + 330 * 60 * 1000 + days * 86400_000).toISOString().slice(0, 10);
}

function endOfMonthIst(): string {
  const now = new Date(Date.now() + 330 * 60 * 1000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

function formatDdmmyyyy(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

export function CreatePortfolioWizardModal({
  open,
  onClose,
  maxExpiryDays = 90,
  isAgency = false,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  maxExpiryDays?: number;
  isAgency?: boolean;
  onCreated: (portfolio: PortfolioConfig) => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const token = useAuthStore((s) => s.token);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const [productType, setProductType] = useState('Personal Loan');
  const [targetRecoveryRate, setTargetRecoveryRate] = useState(45);

  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update' | 'reject'>('skip');

  const todayIst = useMemo(() => getTodayIstIso(), []);
  const maxAllowedDate = useMemo(() => addDaysIst(maxExpiryDays), [maxExpiryDays]);
  const [expiryDate, setExpiryDate] = useState(() => addDaysIst(Math.min(30, maxExpiryDays)));
  const [busy, setBusy] = useState(false);

  const handleFile = async (file: File) => {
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

  const resetAndClose = () => {
    setStep(1);
    setName('');
    setClientName('');
    setProductType('Personal Loan');
    setTargetRecoveryRate(45);
    setFileName('');
    setRows([]);
    setExpiryDate(addDaysIst(Math.min(30, maxExpiryDays)));
    onClose();
  };

  const expiryError = useMemo(() => {
    if (!expiryDate) return 'Data Expiry Date is required.';
    if (expiryDate < todayIst) return `Expiry date cannot be before today (${formatDdmmyyyy(todayIst)}).`;
    if (isAgency && expiryDate > maxAllowedDate) {
      return `Agency expiry date cannot exceed ${maxExpiryDays} days (${formatDdmmyyyy(maxAllowedDate)}).`;
    }
    return null;
  }, [expiryDate, todayIst, isAgency, maxAllowedDate, maxExpiryDays]);

  const handleSubmit = async () => {
    if (!name.trim()) {
      setStep(1);
      addToast({ title: 'Portfolio name is required', variant: 'error' });
      return;
    }
    if (expiryError) {
      addToast({ title: expiryError, variant: 'error' });
      return;
    }
    setBusy(true);
    try {
      const created = await apiFetch<{ portfolio: PortfolioConfig }>('/portfolios', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          clientName: clientName.trim() || 'Direct Client',
          productType,
          targetRecoveryRate: Number(targetRecoveryRate) || 0,
          expiryDate,
        }),
      });

      let uploadSummary = '';
      if (rows.length > 0) {
        const upRes = await apiFetch<{
          batch: { successRows: number; failedRows: number };
        }>(`/portfolios/${created.portfolio.id}/upload`, {
          method: 'POST',
          body: JSON.stringify({
            fileName: fileName || 'portfolio-allocations.xlsx',
            duplicateMode,
            rows,
          }),
        });
        uploadSummary = ` · ${upRes.batch.successRows} accounts uploaded` + (upRes.batch.failedRows ? ` (${upRes.batch.failedRows} skipped/failed)` : '');
      }

      addToast({
        title: `Portfolio "${created.portfolio.name}" created`,
        description: `Active until ${formatDdmmyyyy(expiryDate)} 23:59 IST${uploadSummary}`,
        variant: 'success',
      });
      onCreated(created.portfolio);
      resetAndClose();
    } catch (err) {
      addToast({
        title: 'Failed to create portfolio',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title="Create Portfolio & Set Data Expiry" onClose={resetAndClose} maxWidth="max-w-2xl">
      <div className="space-y-4 text-xs">
        <div className="flex items-center gap-2 border-b border-border pb-3">
          {[
            { num: 1 as const, label: '1. Portfolio Details' },
            { num: 2 as const, label: '2. Upload Data' },
            { num: 3 as const, label: '3. Data Expiry Date' },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => {
                if (s.num === 1 || name.trim()) setStep(s.num);
              }}
              className={`rounded-full px-3 py-1 font-medium transition ${
                step === s.num
                  ? 'bg-accent text-white'
                  : step > s.num
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-bg-app text-text-muted'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium">Portfolio Name *</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., HDFC Retail PL Q4 2026"
                className="h-9 w-full rounded-lg border border-border bg-bg-surface px-3"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium">Client / Lender</label>
                <input
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="e.g., HDFC Bank"
                  className="h-9 w-full rounded-lg border border-border bg-bg-surface px-3"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Product Type</label>
                <select
                  value={productType}
                  onChange={(e) => setProductType(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2"
                >
                  <option value="Personal Loan">Personal Loan</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Auto Loan">Auto Loan</option>
                  <option value="Business Loan">Business Loan</option>
                  <option value="Home Loan">Home Loan</option>
                  <option value="Two Wheeler">Two Wheeler</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium">Target Recovery Rate (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={targetRecoveryRate}
                onChange={(e) => setTargetRecoveryRate(Number(e.target.value))}
                className="h-9 w-40 rounded-lg border border-border bg-bg-surface px-3"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={resetAndClose}>Cancel</Button>
              <Button
                onClick={() => {
                  if (!name.trim()) {
                    addToast({ title: 'Enter a portfolio name to continue', variant: 'error' });
                    return;
                  }
                  setStep(2);
                }}
              >
                Next: Upload Data
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-text-muted">Upload `.xlsx` or `.csv` allocation rows for this portfolio (optional — you can also upload later while active).</p>
              <Button variant="outline" size="sm" onClick={downloadTemplate}>
                <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                Download Template
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium">Duplicate Account Handling</label>
                <select
                  value={duplicateMode}
                  onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'update' | 'reject')}
                  className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2"
                >
                  <option value="skip">Skip existing accounts</option>
                  <option value="update">Update existing accounts</option>
                  <option value="reject">Reject duplicates</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Select Excel / CSV File</label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                  }}
                  className="block w-full text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-accent/10 file:px-3 file:py-1.5 file:font-medium file:text-accent"
                />
              </div>
            </div>
            {rows.length > 0 && (
              <div className="rounded-lg border border-border bg-bg-app p-3">
                <p className="mb-2 flex items-center gap-1.5 font-medium text-emerald-700">
                  <Upload className="h-3.5 w-3.5" />
                  Parsed {rows.length} rows from <strong>{fileName}</strong>
                </p>
                <div className="max-h-36 overflow-auto rounded border border-border bg-bg-surface">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-bg-app text-text-muted">
                      <tr>
                        {Object.keys(rows[0]).slice(0, 5).map((k) => (
                          <th key={k} className="px-2 py-1 font-medium">{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 5).map((r, idx) => (
                        <tr key={idx} className="border-t border-border">
                          {Object.keys(rows[0]).slice(0, 5).map((k) => (
                            <td key={k} className="px-2 py-1">{String(r[k] ?? '')}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={resetAndClose}>Cancel</Button>
                <Button onClick={() => setStep(3)}>Next: Set Data Expiry</Button>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <p className="font-semibold">Data Expiry Controls Visibility & Editability (IST)</p>
              <p className="mt-0.5 text-[11px]">
                Until <strong>23:59 IST</strong> on the expiry date, Employees can work &amp; call assigned accounts and your Agency has full access.
                After expiry, Employees lose access and your Agency switches to <strong>Read-Only (latest 6 months)</strong>. No records are ever deleted.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block font-medium">Quick Presets</label>
              <div className="flex flex-wrap gap-2">
                {[30, 60, 90].filter((d) => !isAgency || d <= maxExpiryDays).map((d) => {
                  const target = addDaysIst(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setExpiryDate(target)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${
                        expiryDate === target ? 'border-accent bg-accent text-white' : 'border-border bg-bg-surface text-text-main hover:bg-bg-app'
                      }`}
                    >
                      {d} days ({formatDdmmyyyy(target)})
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setExpiryDate(endOfMonthIst())}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    expiryDate === endOfMonthIst() ? 'border-accent bg-accent text-white' : 'border-border bg-bg-surface text-text-main hover:bg-bg-app'
                  }`}
                >
                  End of Month ({formatDdmmyyyy(endOfMonthIst())})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium">Data Expiry Date *</label>
                <div className="relative">
                  <input
                    type="date"
                    value={expiryDate}
                    min={todayIst}
                    max={isAgency ? maxAllowedDate : undefined}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border bg-bg-surface px-3"
                  />
                </div>
                <p className="mt-1 text-[11px] text-text-muted">
                  Selected: <strong>{formatDdmmyyyy(expiryDate)}</strong> (23:59 IST)
                  {isAgency ? ` · Max ${maxExpiryDays} days` : ''}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-bg-app p-3">
                <p className="flex items-center gap-1.5 font-semibold text-text-main">
                  <Calendar className="h-3.5 w-3.5 text-accent" />
                  Summary
                </p>
                <ul className="mt-1.5 space-y-1 text-[11px] text-text-muted">
                  <li>Portfolio: <strong className="text-text-main">{name}</strong></li>
                  <li>Accounts queued: <strong className="text-text-main">{rows.length}</strong></li>
                  <li>Expires on: <strong className="text-text-main">{formatDdmmyyyy(expiryDate)} 23:59 IST</strong></li>
                </ul>
              </div>
            </div>

            {expiryError && (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700">{expiryError}</p>
            )}

            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={resetAndClose}>Cancel</Button>
                <Button onClick={handleSubmit} disabled={busy || Boolean(expiryError)}>
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  {busy ? 'Creating...' : 'Create Portfolio'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
