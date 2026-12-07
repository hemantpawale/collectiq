import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { PortfolioConfig } from '@/types';
import { ModalShell } from './AllocationModals';

export interface AllocationEditTarget {
  id: string;
  accountNumber: string;
  customerName: string;
  phone: string;
  city: string;
  state?: string;
  bucket: string;
  dpd: number;
  overdueAmount: number;
  principalAmount: number;
  allocationDate: string;
  agentId: string;
  status: string;
}

export function AddEditAllocationModal({
  open,
  target,
  portfolios,
  agents,
  onClose,
  onSaved,
}: {
  open: boolean;
  target: AllocationEditTarget | null;
  portfolios: PortfolioConfig[];
  agents: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    accountNumber: '',
    customerName: '',
    phone: '',
    city: '',
    state: '',
    bucket: '0-30',
    dpd: '0',
    principalAmount: '0',
    overdueAmount: '0',
    allocationDate: today,
    portfolioId: '',
    assignedTo: '',
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setForm({
        accountNumber: target.accountNumber,
        customerName: target.customerName,
        phone: target.phone,
        city: target.city || '',
        state: target.state || '',
        bucket: target.bucket || '0-30',
        dpd: String(target.dpd || 0),
        principalAmount: String(target.principalAmount || 0),
        overdueAmount: String(target.overdueAmount || 0),
        allocationDate: target.allocationDate || today,
        portfolioId: '',
        assignedTo: target.agentId || '',
      });
    } else {
      setForm({
        accountNumber: '',
        customerName: '',
        phone: '',
        city: '',
        state: '',
        bucket: '0-30',
        dpd: '0',
        principalAmount: '0',
        overdueAmount: '0',
        allocationDate: today,
        portfolioId: '',
        assignedTo: '',
      });
    }
  }, [target, today, open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (target) {
        await apiFetch(`/allocations/${target.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            customerName: form.customerName,
            phone: form.phone,
            city: form.city,
            state: form.state,
            bucket: form.bucket,
            dpd: Number(form.dpd) || 0,
            principalAmount: Number(form.principalAmount) || 0,
            overdueAmount: Number(form.overdueAmount) || 0,
            allocationDate: form.allocationDate,
            assignedTo: form.assignedTo,
          }),
        });
        addToast({ title: 'Allocation updated', variant: 'success' });
      } else {
        await apiFetch('/allocations', {
          method: 'POST',
          body: JSON.stringify({
            accountNumber: form.accountNumber,
            customerName: form.customerName,
            phone: form.phone,
            city: form.city,
            state: form.state,
            bucket: form.bucket,
            dpd: Number(form.dpd) || 0,
            principalAmount: Number(form.principalAmount) || 0,
            overdueAmount: Number(form.overdueAmount) || 0,
            allocationDate: form.allocationDate,
            portfolioId: form.portfolioId || null,
            assignedTo: form.assignedTo || undefined,
          }),
        });
        addToast({ title: 'Allocation added', variant: 'success' });
      }
      onSaved();
      onClose();
    } catch (err) {
      addToast({ title: 'Save failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title={target ? `Edit ${target.accountNumber}` : 'Add Single Allocation'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium">Account No *</label>
            <input required disabled={Boolean(target)} value={form.accountNumber} onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2 disabled:opacity-60" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Customer Name *</label>
            <input required value={form.customerName} onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Mobile *</label>
            <input required value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Allocation Date *</label>
            <input type="date" required value={form.allocationDate} onChange={(e) => setForm((f) => ({ ...f, allocationDate: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">City</label>
            <input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Bucket</label>
            <input value={form.bucket} onChange={(e) => setForm((f) => ({ ...f, bucket: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">Overdue Amount (₹)</label>
            <input type="number" min="0" value={form.overdueAmount} onChange={(e) => setForm((f) => ({ ...f, overdueAmount: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          <div>
            <label className="mb-1 block font-medium">DPD</label>
            <input type="number" min="0" value={form.dpd} onChange={(e) => setForm((f) => ({ ...f, dpd: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
          </div>
          {!target && (
            <div>
              <label className="mb-1 block font-medium">Portfolio</label>
              <select value={form.portfolioId} onChange={(e) => setForm((f) => ({ ...f, portfolioId: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
                <option value="">Default</option>
                {portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block font-medium">Assigned Employee</label>
            <select value={form.assignedTo} onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
              <option value="">Unassigned</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function ExportAllocationsModal({
  open,
  onClose,
  queryParams,
}: {
  open: boolean;
  onClose: () => void;
  queryParams: URLSearchParams;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [filename, setFilename] = useState(`solvance-allocations-${new Date().toISOString().slice(0, 10)}`);
  const [includeFeedback, setIncludeFeedback] = useState(true);
  const [busy, setBusy] = useState(false);

  const runExport = async () => {
    setBusy(true);
    try {
      const params = new URLSearchParams(queryParams.toString());
      if (includeFeedback) params.set('includeFeedback', 'true');
      const res = await apiFetch<{ rows: Record<string, unknown>[]; total: number }>(
        `/allocations/export?${params.toString()}`,
      );
      if (format === 'csv') {
        const ws = XLSX.utils.json_to_sheet(res.rows);
        const csv = XLSX.utils.sheet_to_csv(ws);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${filename}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const ws = XLSX.utils.json_to_sheet(res.rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Allocations');
        XLSX.writeFile(wb, `${filename}.xlsx`);
      }
      addToast({ title: `Exported ${res.total} rows`, variant: 'success' });
      onClose();
    } catch (err) {
      addToast({ title: 'Export blocked', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title="Export Allocations" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block font-medium">File Name</label>
          <input value={filename} onChange={(e) => setFilename(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2" />
        </div>
        <div>
          <label className="mb-1 block font-medium">Format</label>
          <select value={format} onChange={(e) => setFormat(e.target.value as 'xlsx' | 'csv')} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="csv">CSV (.csv)</option>
          </select>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={includeFeedback} onChange={(e) => setIncludeFeedback(e.target.checked)} />
          <span>Include latest feedback &amp; remarks</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void runExport()} disabled={busy}>
            <Download className="h-3.5 w-3.5" /> {busy ? 'Exporting...' : 'Download Export'}
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
