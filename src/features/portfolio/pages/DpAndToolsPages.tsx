import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  ArrowRight,
  Check,
  Download,
  FileSpreadsheet,
  GripVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { DpCategory, DpCodeConfig } from '@/types';

const CATEGORIES: DpCategory[] = [
  'PTP',
  'CBK',
  'BPTP',
  'LPTP',
  'RNR',
  'Wrong Number',
  'Dispute',
  'Paid',
  'Other',
];

export function SetDpCodesPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [codes, setCodes] = useState<DpCodeConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DpCodeConfig | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DpCodeConfig | null>(null);
  const [form, setForm] = useState({
    code: '',
    label: '',
    category: 'PTP' as DpCategory,
    color: '#F97316',
    requiresDate: false,
    requiresAmount: false,
    requiresRemark: false,
    isActive: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ dpCodes: DpCodeConfig[] }>('/portfolio-settings/dp-codes');
      setCodes(res.dpCodes);
    } catch (err) {
      addToast({ title: 'Failed to load DP codes', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return codes.filter((c) => {
      if (catFilter && c.category !== catFilter) return false;
      if (q && !`${c.code} ${c.label} ${c.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [codes, search, catFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: '',
      label: '',
      category: 'PTP',
      color: '#F97316',
      requiresDate: false,
      requiresAmount: false,
      requiresRemark: false,
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (dp: DpCodeConfig) => {
    setEditing(dp);
    setForm({
      code: dp.code,
      label: dp.label,
      category: dp.category,
      color: dp.color,
      requiresDate: dp.requiresDate,
      requiresAmount: dp.requiresAmount,
      requiresRemark: dp.requiresRemark,
      isActive: dp.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/portfolio-settings/dp-codes/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        addToast({ title: 'DP code updated', variant: 'success' });
      } else {
        await apiFetch('/portfolio-settings/dp-codes', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        addToast({ title: 'DP code created', variant: 'success' });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      addToast({ title: 'Save failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleToggleActive = async (dp: DpCodeConfig) => {
    try {
      await apiFetch(`/portfolio-settings/dp-codes/${dp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !dp.isActive }),
      });
      await load();
    } catch (err) {
      addToast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await apiFetch<{ softDeleted?: boolean }>(`/portfolio-settings/dp-codes/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      addToast({
        title: res.softDeleted ? 'DP code deactivated (used in logs)' : 'DP code deleted',
        variant: 'success',
      });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      addToast({ title: 'Delete failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleDrop = async (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const next = [...codes];
    const fromIdx = next.findIndex((c) => c.id === dragId);
    const toIdx = next.findIndex((c) => c.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setCodes(next);
    setDragId(null);
    await apiFetch('/portfolio-settings/dp-codes/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds: next.map((c) => c.id) }),
    }).catch(() => {});
  };

  const handleExportExcel = () => {
    const ws = XLSX.utils.json_to_sheet(
      codes.map((c) => ({
        code: c.code,
        label: c.label,
        category: c.category,
        color: c.color,
        requiresDate: c.requiresDate,
        requiresAmount: c.requiresAmount,
        requiresRemark: c.requiresRemark,
        isActive: c.isActive,
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DP Codes');
    XLSX.writeFile(wb, 'dp-codes.xlsx');
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
      const res = await apiFetch<{ imported: number }>('/portfolio-settings/dp-codes/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      addToast({ title: `Imported ${res.imported} DP code(s)`, variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: 'Import failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Set DP Codes"
        description="Configure disposition codes feeding dashboard cards and post-call disposition dropdowns."
        breadcrumbs={['Portfolio Settings', 'Set DP Codes']}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-control border border-border bg-bg-surface px-3 py-2 text-xs font-medium text-text hover:bg-bg-subtle">
              <Upload className="h-3.5 w-3.5" /> Import Excel
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportExcel} />
            </label>
            <Button size="sm" variant="outline" onClick={handleExportExcel}>
              <Download className="h-3.5 w-3.5" /> Export Excel
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Add DP Code
            </Button>
          </div>
        }
      />

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code or label..."
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-xs"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            aria-label="Filter by category"
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          >
            <option value="">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No DP codes match"
            description="Add a new disposition code or clear your filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-2 font-medium">Order</th>
                  <th className="py-2 pr-3 font-medium">Code</th>
                  <th className="py-2 pr-3 font-medium">Label</th>
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 font-medium">Requirements</th>
                  <th className="py-2 pr-3 font-medium">Active</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((dp) => (
                  <tr
                    key={dp.id}
                    draggable
                    onDragStart={() => setDragId(dp.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDrop(dp.id)}
                    className="hover:bg-bg-subtle/40"
                  >
                    <td className="py-2.5 pr-2 text-text-muted cursor-grab">
                      <GripVertical className="h-4 w-4" />
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono font-semibold text-white"
                        style={{ backgroundColor: dp.color }}
                      >
                        {dp.code}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-text">{dp.label}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant="neutral">{dp.category}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-text-muted">
                      {[
                        dp.requiresDate && 'Date',
                        dp.requiresAmount && 'Amount',
                        dp.requiresRemark && 'Remark',
                      ]
                        .filter(Boolean)
                        .join(', ') || 'Optional'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(dp)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          dp.isActive ? 'bg-success-soft text-success-fg' : 'bg-bg-subtle text-text-muted'
                        }`}
                      >
                        {dp.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Edit ${dp.code}`} onClick={() => openEdit(dp)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Delete ${dp.code}`} onClick={() => setDeleteTarget(dp)}>
                          <Trash2 className="h-3.5 w-3.5 text-danger" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">
                {editing ? `Edit ${editing.code}` : 'Add DP Code'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Code *</label>
                  <input
                    required
                    disabled={Boolean(editing)}
                    value={form.code}
                    onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                    placeholder="e.g., RTP"
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Color</label>
                  <input
                    type="color"
                    value={form.color}
                    onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                    className="h-[38px] w-full rounded-control border border-border bg-bg-surface p-1"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-text-muted">Label *</label>
                <input
                  required
                  value={form.label}
                  onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder="Refuse to Pay"
                  className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-text-muted">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as DpCategory }))}
                  className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.requiresDate}
                    onChange={(e) => setForm((f) => ({ ...f, requiresDate: e.target.checked }))}
                  />
                  Requires Date
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.requiresAmount}
                    onChange={(e) => setForm((f) => ({ ...f, requiresAmount: e.target.checked }))}
                  />
                  Requires Amount
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.requiresRemark}
                    onChange={(e) => setForm((f) => ({ ...f, requiresRemark: e.target.checked }))}
                  />
                  Requires Remark
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button type="submit">Save</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete DP Code ${deleteTarget?.code}?`}
        description="If this code is already used in call logs or accounts, it will be deactivated instead."
        confirmLabel="Delete"
      />
    </div>
  );
}

export function ExcelToCsvPage() {
  const navigate = useNavigate();
  const addToast = useUIStore((s) => s.addToast);
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [sheets, setSheets] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [fileName, setFileName] = useState('');
  const [trimSpaces, setTrimSpaces] = useState(true);
  const [removeEmptyRows, setRemoveEmptyRows] = useState(true);
  const [normalizeMobile, setNormalizeMobile] = useState(true);
  const [dateFormat, setDateFormat] = useState<'YYYY-MM-DD' | 'DD/MM/YYYY'>('YYYY-MM-DD');
  const [delimiter, setDelimiter] = useState<',' | ';' | '\t'>(',');

  const [rowsState, setRowsState] = useState<Record<string, unknown>[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const handleFile = async (file: File) => {
    if (file.size > 25 * 1024 * 1024) {
      addToast({ title: 'File too large', description: 'Maximum upload size is 25 MB.', variant: 'error' });
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      setWorkbook(wb);
      setSheets(wb.SheetNames);
      setActiveSheet(wb.SheetNames[0] || '');
      setFileName(file.name);
      setPage(1);
    } catch (err) {
      addToast({ title: 'Could not read file', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const clearUploadedFile = () => {
    setWorkbook(null);
    setSheets([]);
    setActiveSheet('');
    setFileName('');
    setRowsState([]);
    setSelectedIndices(new Set());
    setEditingIndex(null);
    setPage(1);
    addToast({ title: 'Uploaded file removed', variant: 'success' });
  };

  const processedRows = useMemo(() => {
    if (!workbook || !activeSheet) return [];
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[activeSheet], {
      defval: '',
    });
    const out: Record<string, unknown>[] = [];
    for (const row of raw) {
      const next: Record<string, unknown> = {};
      let hasValue = false;
      for (const [k, v] of Object.entries(row)) {
        const key = trimSpaces ? k.trim() : k;
        let val = v;
        if (val instanceof Date) {
          const y = val.getFullYear();
          const m = String(val.getMonth() + 1).padStart(2, '0');
          const d = String(val.getDate()).padStart(2, '0');
          val = dateFormat === 'DD/MM/YYYY' ? `${d}/${m}/${y}` : `${y}-${m}-${d}`;
        } else if (typeof val === 'string' && trimSpaces) {
          val = val.trim();
        }
        if (normalizeMobile && /mobile|phone|contact/i.test(key)) {
          const digits = String(val ?? '').replace(/\D/g, '');
          if (digits.length === 12 && digits.startsWith('91')) val = digits.slice(2);
          else if (digits.length === 11 && digits.startsWith('0')) val = digits.slice(1);
          else if (digits) val = digits;
        }
        if (String(val ?? '').trim() !== '') hasValue = true;
        next[key] = val;
      }
      if (removeEmptyRows && !hasValue) continue;
      out.push(next);
    }
    return out;
  }, [workbook, activeSheet, trimSpaces, removeEmptyRows, normalizeMobile, dateFormat]);

  useEffect(() => {
    setRowsState(processedRows);
    setSelectedIndices(new Set());
    setEditingIndex(null);
    setPage(1);
  }, [processedRows]);

  const headers = useMemo(
    () => (rowsState.length > 0 ? Object.keys(rowsState[0]) : []),
    [rowsState],
  );

  const totalPages = Math.max(1, Math.ceil(rowsState.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = rowsState.slice(startIdx, startIdx + pageSize);

  const allOnPageSelected =
    pageRows.length > 0 && pageRows.every((_, i) => selectedIndices.has(startIdx + i));

  const toggleSelectAllPage = () => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        pageRows.forEach((_, i) => next.delete(startIdx + i));
      } else {
        pageRows.forEach((_, i) => next.add(startIdx + i));
      }
      return next;
    });
  };

  const toggleSelectRow = (absIdx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(absIdx)) next.delete(absIdx);
      else next.add(absIdx);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIndices.size === 0) return;
    const count = selectedIndices.size;
    setRowsState((prev) => prev.filter((_, idx) => !selectedIndices.has(idx)));
    setSelectedIndices(new Set());
    setEditingIndex(null);
    addToast({ title: `Deleted ${count} selected row(s)`, variant: 'success' });
  };

  const handleDeleteRow = (absIdx: number) => {
    setRowsState((prev) => prev.filter((_, idx) => idx !== absIdx));
    setSelectedIndices((prev) => {
      const next = new Set<number>();
      prev.forEach((i) => {
        if (i < absIdx) next.add(i);
        else if (i > absIdx) next.add(i - 1);
      });
      return next;
    });
    if (editingIndex === absIdx) setEditingIndex(null);
  };

  const startEditRow = (absIdx: number) => {
    const row = rowsState[absIdx];
    const draft: Record<string, string> = {};
    headers.forEach((h) => {
      draft[h] = String(row[h] ?? '');
    });
    setEditingIndex(absIdx);
    setEditDraft(draft);
  };

  const saveEditRow = () => {
    if (editingIndex === null) return;
    setRowsState((prev) =>
      prev.map((r, idx) => (idx === editingIndex ? { ...r, ...editDraft } : r)),
    );
    setEditingIndex(null);
    addToast({ title: 'Row updated', variant: 'success' });
  };

  const downloadCsv = () => {
    if (rowsState.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rowsState);
    const csv = XLSX.utils.sheet_to_csv(ws, { FS: delimiter });
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, '') || 'converted'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadExcel = () => {
    if (rowsState.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rowsState);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Converted');
    XLSX.writeFile(wb, `${fileName.replace(/\.[^.]+$/, '') || 'converted'}.xlsx`);
  };

  const useInCreatePortfolio = () => {
    try {
      sessionStorage.setItem(
        'solvance_converted_portfolio_rows',
        JSON.stringify({ fileName, rows: rowsState }),
      );
      navigate('/portfolio-settings/create');
    } catch {
      addToast({ title: 'Dataset too large for quick handoff', description: 'Download CSV and upload directly.', variant: 'warning' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Excel to CSV Tool"
        description="Convert, clean, edit or delete rows, normalize mobile numbers, and preview Excel/CSV sheets."
        breadcrumbs={['Portfolio Settings', 'Excel to CSV Tool']}
      />

      <Card
        className="border-dashed border-2 border-border p-6 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) handleFile(f);
        }}
      >
        <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-primary" />
        <p className="text-sm font-medium text-text">
          {fileName ? `Loaded: ${fileName} (${rowsState.length} rows)` : 'Drag and drop .xlsx, .xls, or .csv here'}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-control bg-primary px-4 py-2 text-xs font-medium text-white hover:opacity-95">
            <Upload className="h-3.5 w-3.5" /> {fileName ? 'Replace File' : 'Choose File'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleFile(f);
              }}
            />
          </label>
          {workbook && (
            <Button type="button" size="sm" variant="danger" onClick={clearUploadedFile}>
              <Trash2 className="h-3.5 w-3.5" /> Delete File
            </Button>
          )}
        </div>
      </Card>

      {workbook && (
        <Card className="space-y-4 p-4">
          <div className="flex flex-wrap items-end gap-4 text-xs">
            <div>
              <label className="mb-1 block font-medium text-text-muted">Sheet</label>
              <select
                value={activeSheet}
                onChange={(e) => setActiveSheet(e.target.value)}
                className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3"
              >
                {sheets.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">Date Format</label>
              <select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as 'YYYY-MM-DD' | 'DD/MM/YYYY')}
                className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3"
              >
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">CSV Delimiter</label>
              <select
                value={delimiter}
                onChange={(e) => setDelimiter(e.target.value as ',' | ';' | '\t')}
                className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3"
              >
                <option value=",">Comma (,)</option>
                <option value=";">Semicolon (;)</option>
                <option value={'\t'}>Tab</option>
              </select>
            </div>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={trimSpaces} onChange={(e) => setTrimSpaces(e.target.checked)} />
              Trim spaces
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={removeEmptyRows} onChange={(e) => setRemoveEmptyRows(e.target.checked)} />
              Remove empty rows
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={normalizeMobile} onChange={(e) => setNormalizeMobile(e.target.checked)} />
              Normalize mobile (10-digit)
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={downloadCsv} disabled={rowsState.length === 0}>
                <Download className="h-3.5 w-3.5" /> Download CSV (UTF-8)
              </Button>
              <Button size="sm" variant="outline" onClick={downloadExcel} disabled={rowsState.length === 0}>
                <Download className="h-3.5 w-3.5" /> Download Excel (.xlsx)
              </Button>
              <Button size="sm" variant="secondary" onClick={useInCreatePortfolio} disabled={rowsState.length === 0}>
                Use in Create Portfolio <ArrowRight className="h-3.5 w-3.5" />
              </Button>
              {selectedIndices.size > 0 && (
                <Button size="sm" variant="danger" onClick={handleDeleteSelected}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete Selected ({selectedIndices.size})
                </Button>
              )}
            </div>
            <span className="text-xs text-text-muted">
              Showing {rowsState.length === 0 ? 0 : startIdx + 1}–{Math.min(startIdx + pageSize, rowsState.length)} of {rowsState.length} rows
            </span>
          </div>

          <div className="max-h-[460px] overflow-auto rounded-control border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-bg-subtle text-text-muted">
                <tr>
                  <th className="w-9 px-2.5 py-2">
                    <input
                      type="checkbox"
                      aria-label="Select all rows on page"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAllPage}
                    />
                  </th>
                  <th className="whitespace-nowrap px-2.5 py-2 font-medium">Sr. No</th>
                  {headers.map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                  ))}
                  <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageRows.map((r, i) => {
                  const absIdx = startIdx + i;
                  const isEditing = editingIndex === absIdx;
                  const isChecked = selectedIndices.has(absIdx);
                  return (
                    <tr key={absIdx} className={isChecked ? 'bg-primary/5' : 'hover:bg-bg-subtle/40'}>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Select row ${absIdx + 1}`}
                          checked={isChecked}
                          onChange={() => toggleSelectRow(absIdx)}
                        />
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-text-muted">
                        {absIdx + 1}
                      </td>
                      {headers.map((h) => (
                        <td key={h} className="whitespace-nowrap px-3 py-1.5">
                          {isEditing ? (
                            <input
                              value={editDraft[h] ?? ''}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, [h]: e.target.value }))
                              }
                              className="min-w-[110px] rounded border border-primary bg-bg-surface px-1.5 py-0.5 text-xs"
                            />
                          ) : (
                            String(r[h] ?? '')
                          )}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={`Save row ${absIdx + 1}`}
                              onClick={saveEditRow}
                            >
                              <Check className="h-3.5 w-3.5 text-success" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={`Cancel edit row ${absIdx + 1}`}
                              onClick={() => setEditingIndex(null)}
                            >
                              <X className="h-3.5 w-3.5 text-text-muted" />
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit row ${absIdx + 1}`}
                              onClick={() => startEditRow(absIdx)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete row ${absIdx + 1}`}
                              onClick={() => handleDeleteRow(absIdx)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-danger" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 text-xs">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </Button>
              <span className="text-text-muted">
                Page {safePage} of {totalPages}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
