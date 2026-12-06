import { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderPlus,
  Shuffle,
  Sliders,
  Upload,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, FloatingInput, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { PortfolioConfig } from '@/types';
import { formatCurrency } from '@/lib/utils';

interface PortfoliosResponse {
  portfolios: PortfolioConfig[];
  agents: { id: string; name: string; team: string; status: string }[];
  fos: { id: string; name: string; zone: string }[];
}

interface ParsedExcelRow {
  accountNumber: string;
  customerName: string;
  phone: string;
  city?: string;
  loanAmount?: number;
  overdueAmount: number;
  dpd?: number;
  bucket?: string;
}

type ActiveTab = 'portfolios' | 'excel' | 'random';

function normalizeRow(raw: Record<string, unknown>, idx: number): ParsedExcelRow | null {
  const get = (...keys: string[]) => {
    for (const k of Object.keys(raw)) {
      const low = k.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(low)) return raw[k];
    }
    return undefined;
  };
  const accountNumber = String(get('accountnumber', 'accountno', 'acno', 'loanid', 'id') ?? `IMP-${Date.now()}-${idx}`).trim();
  const customerName = String(get('customername', 'name', 'borrower', 'clientname') ?? '').trim();
  const phone = String(get('phone', 'mobile', 'phonenumber', 'mobileno', 'contact') ?? '').trim();
  const overdueAmount = Number(get('overdueamount', 'overdue', 'dueamount', 'emioverdue', 'amount') ?? 0);
  const loanAmountRaw = get('loanamount', 'principalamount', 'principal', 'sanctionamount');
  const dpdRaw = get('dpd', 'dayspastdue');
  const bucketRaw = get('bucket');
  const cityRaw = get('city', 'location');

  if (!customerName || !phone) return null;
  return {
    accountNumber,
    customerName,
    phone,
    city: cityRaw ? String(cityRaw).trim() : 'Mumbai',
    loanAmount: loanAmountRaw !== undefined ? Number(loanAmountRaw) : undefined,
    overdueAmount: Number.isFinite(overdueAmount) && overdueAmount >= 0 ? overdueAmount : 0,
    dpd: dpdRaw !== undefined && Number.isFinite(Number(dpdRaw)) ? Math.max(0, Math.round(Number(dpdRaw))) : 45,
    bucket: bucketRaw ? String(bucketRaw).trim() : undefined,
  };
}

export function PortfolioSettingsPage() {
  const addToast = useUIStore((s) => s.addToast);
  const today = new Date().toISOString().slice(0, 10);
  const defaultTo = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const [tab, setTab] = useState<ActiveTab>('portfolios');
  const [data, setData] = useState<PortfoliosResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Portfolio Creation Form
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [productType, setProductType] = useState('Personal Loan');
  const [bucket, setBucket] = useState('B1 (31-60)');
  const [minOverdue, setMinOverdue] = useState('5000');
  const [maxOverdue, setMaxOverdue] = useState('500000');
  const [minLoan, setMinLoan] = useState('25000');
  const [maxLoan, setMaxLoan] = useState('2500000');
  const [allocFrom, setAllocFrom] = useState(today);
  const [allocTo, setAllocTo] = useState(defaultTo);

  // Excel Upload State
  const [excelPortfolioId, setExcelPortfolioId] = useState('');
  const [excelRows, setExcelRows] = useState<ParsedExcelRow[]>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [filterByValueSet, setFilterByValueSet] = useState(true);
  const [importing, setImporting] = useState(false);

  // Random Allocation State
  const [randomPortfolioId, setRandomPortfolioId] = useState('');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [selectedFos, setSelectedFos] = useState<string[]>([]);
  const [randFrom, setRandFrom] = useState(today);
  const [randTo, setRandTo] = useState(defaultTo);
  const [respectValueSet, setRespectValueSet] = useState(true);
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [allocLimit, setAllocLimit] = useState('');
  const [allocating, setAllocating] = useState(false);
  const [lastResult, setLastResult] = useState<{
    allocatedCount: number;
    distribution: Record<string, number>;
    allocationFrom: string;
    allocationTo: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<PortfoliosResponse>('/portfolios');
      setData(res);
      if (res.portfolios.length) {
        setExcelPortfolioId((prev) => prev || res.portfolios[0].id);
        setRandomPortfolioId((prev) => prev || res.portfolios[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/portfolios', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim(),
          productType,
          bucket,
          minOverdueAmount: Number(minOverdue) || 0,
          maxOverdueAmount: Number(maxOverdue) || 100000,
          minLoanAmount: Number(minLoan) || 0,
          maxLoanAmount: Number(maxLoan) || 500000,
          allocationFrom: allocFrom,
          allocationTo: allocTo,
        }),
      });
      addToast({ title: 'Portfolio created', description: `${name} with Value Set & Date Limit saved.`, variant: 'success' });
      setName('');
      setCode('');
      setShowCreate(false);
      void load();
    } catch (err) {
      addToast({ title: 'Creation failed', description: err instanceof Error ? err.message : 'Check fields', variant: 'error' });
    }
  };

  const togglePortfolioStatus = async (p: PortfolioConfig) => {
    const next = p.status === 'Active' ? 'Paused' : 'Active';
    await apiFetch(`/portfolios/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    addToast({ title: `${p.name} marked ${next}`, variant: 'success' });
    void load();
  };

  const handleDownloadTemplate = () => {
    const sample = [
      {
        accountNumber: 'LN-900101',
        customerName: 'Ramesh Deshmukh',
        phone: '+919876543210',
        city: 'Pune',
        loanAmount: 250000,
        overdueAmount: 42000,
        dpd: 48,
        bucket: 'B1 (31-60)',
      },
      {
        accountNumber: 'LN-900102',
        customerName: 'Sunita Patil',
        phone: '+919820112233',
        city: 'Mumbai',
        loanAmount: 180000,
        overdueAmount: 29500,
        dpd: 65,
        bucket: 'B2 (61-90)',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Accounts');
    XLSX.writeFile(wb, 'solvance-portfolio-template.xlsx');
    addToast({ title: 'Template downloaded', variant: 'success' });
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExcelFileName(file.name);
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);
    const parsed = rawRows.map(normalizeRow).filter((r): r is ParsedExcelRow => r !== null);
    setExcelRows(parsed);
    if (!parsed.length) {
      addToast({
        title: 'No valid rows found',
        description: 'Ensure columns include customerName, phone, and overdueAmount.',
        variant: 'warning',
      });
    } else {
      addToast({ title: `Parsed ${parsed.length} rows from ${file.name}`, variant: 'success' });
    }
  };

  const handleImportExcel = async () => {
    if (!excelPortfolioId || !excelRows.length) return;
    setImporting(true);
    try {
      const res = await apiFetch<{ imported: number; updated: number; skippedValueSet: number }>(
        `/portfolios/${excelPortfolioId}/import-excel`,
        {
          method: 'POST',
          body: JSON.stringify({ rows: excelRows, filterByValueSet }),
        },
      );
      addToast({
        title: 'Excel import complete',
        description: `${res.imported} imported, ${res.updated} updated${res.skippedValueSet ? `, ${res.skippedValueSet} skipped (Value Set)` : ''}.`,
        variant: 'success',
      });
      setExcelRows([]);
      setExcelFileName('');
      void load();
    } catch (err) {
      addToast({ title: 'Excel import failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setImporting(false);
    }
  };

  const handleRandomAllocate = async () => {
    if (!randomPortfolioId || (!selectedAgents.length && !selectedFos.length)) {
      addToast({ title: 'Select a portfolio and at least one Agent or FOS', variant: 'warning' });
      return;
    }
    setAllocating(true);
    try {
      const res = await apiFetch<{
        allocatedCount: number;
        allocationFrom: string;
        allocationTo: string;
        distribution: Record<string, number>;
        message: string;
      }>(`/portfolios/${randomPortfolioId}/random-allocate`, {
        method: 'POST',
        body: JSON.stringify({
          agentIds: selectedAgents,
          fosIds: selectedFos,
          allocationFrom: randFrom,
          allocationTo: randTo,
          respectValueSet,
          onlyUnassigned,
          limit: allocLimit ? Number(allocLimit) : undefined,
        }),
      });
      setLastResult(res);
      addToast({ title: 'Random allocation complete', description: res.message, variant: 'success' });
      void load();
    } catch (err) {
      addToast({ title: 'Random allocation failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setAllocating(false);
    }
  };

  const activeRandomPortfolio = data?.portfolios.find((p) => p.id === randomPortfolioId);
  const activeExcelPortfolio = data?.portfolios.find((p) => p.id === excelPortfolioId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1">
          <PageHeader
            title="Portfolio Settings & Allocation Rules"
            breadcrumbs={['System', 'Portfolio Settings']}
            onRefresh={() => void load()}
            refreshing={loading}
          />
        </div>
        <Button onClick={() => { setTab('portfolios'); setShowCreate((v) => !v); }}>
          <FolderPlus className="h-4 w-4" />
          New Portfolio
        </Button>
      </div>

      {/* Sub-navigation Tabs */}
      <div data-tour="portfolio-upload" className="flex flex-wrap gap-2">
        {(
          [
            { id: 'portfolios', label: 'Portfolios & Value Set', Icon: Sliders },
            { id: 'excel', label: 'Excel Upload', Icon: FileSpreadsheet },
            { id: 'random', label: 'Random Allocation & Date Limit', Icon: Shuffle },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-control border px-4 text-xs font-semibold transition-colors ${
              tab === id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-bg-surface text-text-secondary hover:bg-bg-muted hover:text-text'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Portfolios & Value Set */}
      {tab === 'portfolios' && (
        <div className="space-y-5">
          {showCreate && (
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-bold text-text">Create Portfolio, Value Set &amp; Date Limit</h2>
              <form onSubmit={handleCreatePortfolio} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FloatingInput label="Portfolio Name" value={name} onChange={(e) => setName(e.target.value)} required />
                <FloatingInput label="Portfolio Code" value={code} onChange={(e) => setCode(e.target.value)} required />
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">Product Type</label>
                  <select
                    value={productType}
                    onChange={(e) => setProductType(e.target.value)}
                    className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                  >
                    <option value="Personal Loan">Personal Loan</option>
                    <option value="Auto Loan">Auto Loan</option>
                    <option value="Credit Card">Credit Card</option>
                    <option value="SME">SME</option>
                    <option value="Home Loan">Home Loan</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">Primary Bucket</label>
                  <select
                    value={bucket}
                    onChange={(e) => setBucket(e.target.value)}
                    className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                  >
                    <option value="B0 (1-30)">B0 (1-30)</option>
                    <option value="B1 (31-60)">B1 (31-60)</option>
                    <option value="B2 (61-90)">B2 (61-90)</option>
                    <option value="B3 (91-120)">B3 (91-120)</option>
                    <option value="B4 (120+)">B4 (120+)</option>
                  </select>
                </div>

                <FloatingInput label="Value Set: Min Overdue (₹)" type="number" value={minOverdue} onChange={(e) => setMinOverdue(e.target.value)} required />
                <FloatingInput label="Value Set: Max Overdue (₹)" type="number" value={maxOverdue} onChange={(e) => setMaxOverdue(e.target.value)} required />
                <FloatingInput label="Value Set: Min Loan (₹)" type="number" value={minLoan} onChange={(e) => setMinLoan(e.target.value)} required />
                <FloatingInput label="Value Set: Max Loan (₹)" type="number" value={maxLoan} onChange={(e) => setMaxLoan(e.target.value)} required />

                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">Allocation Date From</label>
                  <input
                    type="date"
                    value={allocFrom}
                    onChange={(e) => setAllocFrom(e.target.value)}
                    required
                    className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">Allocation Date Limit (To)</label>
                  <input
                    type="date"
                    value={allocTo}
                    onChange={(e) => setAllocTo(e.target.value)}
                    required
                    className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                  />
                </div>
                <div className="flex items-end gap-2 sm:col-span-2">
                  <Button type="submit" className="flex-1">Save Portfolio</Button>
                  <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
                </div>
              </form>
            </Card>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-44 rounded-card" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data?.portfolios.map((p) => (
                <Card key={p.id} className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-text">{p.name}</p>
                        <p className="text-[11px] text-text-muted">
                          {p.code} • {p.productType} • {p.bucket}
                        </p>
                      </div>
                      <Badge variant={p.status === 'Active' ? 'success' : 'warning'}>{p.status}</Badge>
                    </div>

                    <div className="mt-4 space-y-2 rounded-xl border border-border bg-bg p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">Value Set (Overdue)</span>
                        <span className="font-semibold text-text">
                          {formatCurrency(p.minOverdueAmount)} – {formatCurrency(p.maxOverdueAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">Value Set (Loan)</span>
                        <span className="font-semibold text-text">
                          {formatCurrency(p.minLoanAmount)} – {formatCurrency(p.maxLoanAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">Date Limit</span>
                        <span className="font-medium text-text">
                          {p.allocationFrom} → {p.allocationTo}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-border pt-2">
                        <span className="text-text-muted">Accounts / Overdue</span>
                        <span className="font-bold text-primary">
                          {p.accountCount ?? 0} • {formatCurrency(p.totalOverdue ?? 0)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setExcelPortfolioId(p.id);
                        setTab('excel');
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Excel Upload
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRandomPortfolioId(p.id);
                        setRandFrom(p.allocationFrom);
                        setRandTo(p.allocationTo);
                        setTab('random');
                      }}
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Random Allocate
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void togglePortfolioStatus(p)}>
                      {p.status === 'Active' ? 'Pause' : 'Activate'}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Excel Upload */}
      {tab === 'excel' && (
        <Card className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-text">Excel Upload (Portfolio Account Import)</h2>
              <p className="text-xs text-text-muted">
                Upload `.xlsx`, `.xls`, or `.csv` files directly into a selected portfolio with optional Value Set filtering.
              </p>
            </div>
            <Button variant="outline" onClick={handleDownloadTemplate}>
              <Download className="h-4 w-4" />
              Download Sample Excel (.xlsx)
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Target Portfolio</label>
              <select
                aria-label="Target portfolio for Excel upload"
                value={excelPortfolioId}
                onChange={(e) => setExcelPortfolioId(e.target.value)}
                className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
              >
                <option value="">
                  {data?.portfolios.length
                    ? 'Select Target Portfolio...'
                    : 'No portfolios yet — create one in Portfolios & Value Set first'}
                </option>
                {data?.portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code}) — {formatCurrency(p.minOverdueAmount)} to {formatCurrency(p.maxOverdueAmount)}
                  </option>
                ))}
              </select>
              {!data?.portfolios.length && (
                <p className="mt-1.5 text-[11px] text-warning-fg">
                  No portfolios exist yet. Switch to{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setTab('portfolios');
                      setShowCreate(true);
                    }}
                    className="font-semibold underline"
                  >
                    Portfolios &amp; Value Set
                  </button>{' '}
                  to create a portfolio first.
                </p>
              )}
              {activeExcelPortfolio && (
                <p className="mt-1.5 text-[11px] text-text-muted">
                  Value Set: Overdue {formatCurrency(activeExcelPortfolio.minOverdueAmount)}–
                  {formatCurrency(activeExcelPortfolio.maxOverdueAmount)} • Date Limit: {activeExcelPortfolio.allocationFrom} to{' '}
                  {activeExcelPortfolio.allocationTo}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Choose Excel / CSV File</label>
              <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-control border border-dashed border-primary/50 bg-primary-soft/50 px-4 text-xs font-semibold text-primary hover:bg-primary-soft">
                <span className="flex items-center gap-2">
                  <Upload className="h-4 w-4" />
                  {excelFileName || 'Click to select .xlsx, .xls, or .csv file'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => void handleExcelFileChange(e)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-text">
            <input
              type="checkbox"
              checked={filterByValueSet}
              onChange={(e) => setFilterByValueSet(e.target.checked)}
              className="rounded border-border"
            />
            Enforce Portfolio Value Set range during import (skip accounts outside min/max)
          </label>

          {excelRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-text">
                  Preview ({excelRows.length} rows ready)
                </p>
                <Button onClick={() => void handleImportExcel()} disabled={importing}>
                  <CheckCircle2 className="h-4 w-4" />
                  {importing ? 'Importing...' : `Import ${excelRows.length} Accounts`}
                </Button>
              </div>
              <div className="max-h-72 overflow-auto rounded-control border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-bg-muted text-[11px] uppercase text-text-muted">
                    <tr>
                      <th className="px-3 py-2">Account #</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">City</th>
                      <th className="px-3 py-2">Overdue</th>
                      <th className="px-3 py-2">DPD</th>
                      <th className="px-3 py-2">Bucket</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {excelRows.slice(0, 25).map((r, i) => (
                      <tr key={`${r.accountNumber}-${i}`}>
                        <td className="px-3 py-2 font-medium">{r.accountNumber}</td>
                        <td className="px-3 py-2">{r.customerName}</td>
                        <td className="px-3 py-2">{r.phone}</td>
                        <td className="px-3 py-2">{r.city}</td>
                        <td className="px-3 py-2 font-semibold">{formatCurrency(r.overdueAmount)}</td>
                        <td className="px-3 py-2">{r.dpd}</td>
                        <td className="px-3 py-2">{r.bucket || activeExcelPortfolio?.bucket}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: Random Allocation */}
      {tab === 'random' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="space-y-4 p-5 lg:col-span-2">
            <h2 className="text-base font-bold text-text">Random Allocation Engine</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-text-muted">Portfolio</label>
                <select
                  aria-label="Portfolio for random allocation"
                  value={randomPortfolioId}
                  onChange={(e) => setRandomPortfolioId(e.target.value)}
                  className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                >
                  {data?.portfolios.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.accountCount ?? 0} accounts)
                    </option>
                  ))}
                </select>
                {activeRandomPortfolio && (
                  <p className="mt-1 text-[11px] text-text-muted">
                    Value Set: Overdue {formatCurrency(activeRandomPortfolio.minOverdueAmount)}–
                    {formatCurrency(activeRandomPortfolio.maxOverdueAmount)}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-text-muted">
                  <Calendar className="h-3.5 w-3.5" /> Allocation From Date
                </label>
                <input
                  type="date"
                  value={randFrom}
                  onChange={(e) => setRandFrom(e.target.value)}
                  className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-text-muted">
                  <Calendar className="h-3.5 w-3.5" /> Allocation Date Limit (To)
                </label>
                <input
                  type="date"
                  value={randTo}
                  onChange={(e) => setRandTo(e.target.value)}
                  className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                />
              </div>

              <FloatingInput
                label="Max Accounts to Allocate (optional)"
                type="number"
                value={allocLimit}
                onChange={(e) => setAllocLimit(e.target.value)}
              />

              <div className="flex flex-col justify-center gap-2 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={respectValueSet}
                    onChange={(e) => setRespectValueSet(e.target.checked)}
                    className="rounded border-border"
                  />
                  Apply Portfolio Value Set filter
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={onlyUnassigned}
                    onChange={(e) => setOnlyUnassigned(e.target.checked)}
                    className="rounded border-border"
                  />
                  Only unassigned accounts
                </label>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold text-text">Select Agents ({selectedAgents.length} selected)</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedAgents(data?.agents.map((a) => a.id) || [])}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAgents([])}
                    className="text-[11px] text-text-muted hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto rounded-control border border-border p-2 sm:grid-cols-3">
                {data?.agents.map((a) => {
                  const checked = selectedAgents.includes(a.id);
                  return (
                    <label
                      key={a.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${
                        checked ? 'bg-primary-soft text-primary' : 'hover:bg-bg-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedAgents((prev) =>
                            prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id],
                          )
                        }
                      />
                      <span className="truncate">{a.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-text">Optional FOS Selection ({selectedFos.length} selected)</p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {data?.fos.map((f) => {
                  const checked = selectedFos.includes(f.id);
                  return (
                    <label
                      key={f.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs ${
                        checked ? 'border-primary bg-primary-soft text-primary' : 'hover:bg-bg-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedFos((prev) =>
                            prev.includes(f.id) ? prev.filter((id) => id !== f.id) : [...prev, f.id],
                          )
                        }
                      />
                      <span className="truncate">{f.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <Button onClick={() => void handleRandomAllocate()} disabled={allocating}>
              <Shuffle className="h-4 w-4" />
              {allocating ? 'Allocating...' : 'Run Random Allocation'}
            </Button>
          </Card>

          <Card className="space-y-3 p-5">
            <h3 className="text-sm font-bold text-text">Allocation Summary</h3>
            {lastResult ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl bg-success-soft p-3 text-success-fg">
                  <p className="font-bold">{lastResult.allocatedCount} Accounts Randomly Allocated</p>
                  <p className="mt-0.5 text-[11px]">
                    Date Limit: {lastResult.allocationFrom} → {lastResult.allocationTo}
                  </p>
                </div>
                <div className="space-y-1.5">
                  {Object.entries(lastResult.distribution).map(([assignee, count]) => (
                    <div key={assignee} className="flex items-center justify-between rounded-lg bg-bg px-3 py-2">
                      <span className="font-medium text-text">{assignee}</span>
                      <Badge variant="info">{count} accts</Badge>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-text-muted">
                Choose a portfolio, set the Allocation Date Limit, select Agents/FOS, and run Random Allocation to distribute accounts evenly.
              </p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
