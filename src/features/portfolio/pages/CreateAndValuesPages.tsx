import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Save,
  Upload,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { ManualFormat, PortfolioConfig, PortfolioValuesConfig } from '@/types';

const TARGET_FIELDS = [
  { key: 'account_no', label: 'account_no *', required: true },
  { key: 'customer_name', label: 'customer_name *', required: true },
  { key: 'mobile', label: 'mobile *', required: true },
  { key: 'dpd', label: 'dpd *', required: true },
  { key: 'outstanding_amount', label: 'outstanding_amount *', required: true },
  { key: 'due_amount', label: 'due_amount *', required: true },
  { key: 'due_date', label: 'due_date (optional)', required: false },
  { key: 'alt_mobile', label: 'alt_mobile', required: false },
  { key: 'email', label: 'email', required: false },
  { key: 'state', label: 'state', required: false },
  { key: 'city', label: 'city', required: false },
  { key: 'pincode', label: 'pincode', required: false },
];

const MAPPING_STORAGE_KEY = 'solvance_portfolio_col_mapping_v2';

const FIELD_SYNONYMS: Record<string, string[]> = {
  account_no: ['accountno', 'accountnumber', 'acno', 'loannumber', 'loanno', 'loanid', 'lan', 'agreementno', 'contractno', 'account'],
  customer_name: ['customername', 'borrowername', 'applicantname', 'partyname', 'custname', 'clientname', 'name'],
  mobile: ['mobilenumber', 'mobileno', 'mobile', 'phonenumber', 'phoneno', 'phone', 'contactno', 'contactnumber', 'primarymobile'],
  alt_mobile: ['altmobile', 'alternatemobile', 'alternatephone', 'secondarymobile', 'altphone', 'altno'],
  dpd: ['dpd', 'dayspastdue', 'overduedays', 'daysdue'],
  outstanding_amount: ['outstandingamount', 'principaloutstanding', 'closingpos', 'pos', 'totaloutstanding', 'principalamount', 'netreceivable', 'totaldue', 'loanamount'],
  due_amount: ['emiamount', 'dueamount', 'overdueamount', 'installmentamount', 'totalemidue', 'emidue', 'currentdue', 'overdue', 'otherchargesdue'],
  due_date: ['duedate', 'emidate', 'nextduedate', 'paymentduedate', 'emiduedate'],
  email: ['email', 'emailid', 'emailaddress', 'mailid'],
  state: ['state', 'statename', 'region'],
  city: ['city', 'cityname', 'branchname', 'location', 'district', 'town'],
  pincode: ['pincode', 'pin', 'postalcode', 'zipcode', 'zip'],
};

function normColName(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isHeaderSemanticallyAllowed(targetKey: string, header: string): boolean {
  const nh = normColName(header);
  if (targetKey === 'due_date') return /date|dt$/.test(nh) && !/code|amount|id|dealer|branch|emi(?!date)/.test(nh);
  if (targetKey === 'email') return /email|mail/.test(nh) && !/emi|expir|status/.test(nh);
  if (targetKey === 'mobile') return !/alt|alternate|secondary|dealer|branch|code/.test(nh);
  if (targetKey === 'alt_mobile') return /alt|alternate|secondary|other|2$/.test(nh);
  if (targetKey === 'state') return /state|region|zone/.test(nh) && !/charge|due|amount|emi/.test(nh);
  return true;
}

function findBestHeaderForField(targetKey: string, hdrs: string[], used: Set<string>): string {
  const synonyms = FIELD_SYNONYMS[targetKey] || [normColName(targetKey)];
  // 1. Exact priority match against synonym table
  for (const syn of synonyms) {
    const exact = hdrs.find((h) => !used.has(h) && normColName(h) === syn && isHeaderSemanticallyAllowed(targetKey, h));
    if (exact) return exact;
  }
  // 2. Fallback safe substring match (excluding semantic mismatches)
  if (targetKey === 'outstanding_amount') {
    const sub = hdrs.find((h) => !used.has(h) && /outstanding|principal|\bpos\b/i.test(h) && !/charge/i.test(h));
    if (sub) return sub;
  }
  if (targetKey === 'due_amount') {
    const sub = hdrs.find((h) => !used.has(h) && /emi|overdue|due/i.test(h) && !/date/i.test(h));
    if (sub) return sub;
  }
  return '';
}

function parseNumericAmount(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const cleaned = String(raw ?? '').replace(/[₹$,\s]/g, '').trim();
  if (!cleaned) return 0;
  return Number(cleaned);
}

function parseFlexibleDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '';
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
  if (typeof raw === 'number') {
    // Valid Excel serial dates (approx 1982–2064)
    if (raw >= 30000 && raw <= 60000) {
      const utc = new Date(Date.UTC(1899, 11, 30 + Math.floor(raw)));
      return Number.isNaN(utc.getTime()) ? null : utc.toISOString().slice(0, 10);
    }
    return null;
  }
  const str = String(raw).trim();
  if (/^\d{7,}$/.test(str)) return null; // numeric IDs/codes are never valid dates
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const dt = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(dt.getTime()) ? null : iso;
  }
  const ts = Date.parse(str);
  if (Number.isNaN(ts)) return null;
  const yr = new Date(ts).getUTCFullYear();
  if (yr < 1990 || yr > 2100) return null;
  return new Date(ts).toISOString().slice(0, 10);
}

interface ValidationErrorRow {
  row: number;
  accountNo?: string;
  field: string;
  message: string;
}

function normalizeAccountNo(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return Number.isInteger(raw)
      ? raw.toFixed(0)
      : raw.toLocaleString('fullwide', { useGrouping: false });
  }
  const cleaned = String(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      return num.toLocaleString('fullwide', { useGrouping: false });
    }
  }
  return cleaned;
}

function normalizePhone10(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function CreatePortfolioPage() {
  const addToast = useUIStore((s) => s.addToast);
  const today = new Date().toISOString().slice(0, 10);
  const in90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

  const [step, setStep] = useState(1);
  const [mode, setMode] = useState<'create_portfolio' | 'add_accounts' | 'update_accounts'>('create_portfolio');
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [manualFormats, setManualFormats] = useState<ManualFormat[]>([]);
  const [existingPortfolioId, setExistingPortfolioId] = useState('');

  const [details, setDetails] = useState({
    name: '',
    clientName: '',
    productType: 'Personal Loan',
    startDate: today,
    endDate: in90,
    description: '',
    manualFormatId: '',
  });

  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [sourceHeaders, setSourceHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [duplicateStrategy, setDuplicateStrategy] = useState<
    'keep_first' | 'keep_last' | 'merge_sum' | 'keep_all_suffixed' | 'reject'
  >('keep_first');
  const [importOnlyValid, setImportOnlyValid] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [resultSummary, setResultSummary] = useState<{
    portfolioName: string;
    total: number;
    success: number;
    failed: number;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolio-settings/portfolios?pageSize=200').catch(() => ({ portfolios: [] })),
      apiFetch<{ formats: ManualFormat[] }>('/portfolio-settings/manual-formats').catch(() => ({ formats: [] })),
    ]).then(([pfRes, mfRes]) => {
      setPortfolios(pfRes.portfolios);
      if (pfRes.portfolios[0]) setExistingPortfolioId(pfRes.portfolios[0].id);
      setManualFormats(mfRes.formats);
    });

    try {
      const handoff = sessionStorage.getItem('solvance_converted_portfolio_rows');
      if (handoff) {
        const parsed = JSON.parse(handoff) as { fileName: string; rows: Record<string, unknown>[] };
        if (parsed.rows?.length) {
          setFileName(parsed.fileName || 'converted.csv');
          setRawRows(parsed.rows);
          const hdrs = Object.keys(parsed.rows[0]);
          setSourceHeaders(hdrs);
          autoDetectMapping(hdrs);
        }
        sessionStorage.removeItem('solvance_converted_portfolio_rows');
      }
    } catch {
      // ignore
    }
  }, []);

  const autoDetectMapping = (hdrs: string[], skipSaved = false) => {
    let saved: Record<string, string> = {};
    if (!skipSaved) {
      try {
        const raw = localStorage.getItem(MAPPING_STORAGE_KEY);
        if (raw) saved = JSON.parse(raw) as Record<string, string>;
      } catch {
        // ignore
      }
    }
    const used = new Set<string>();
    const next: Record<string, string> = {};
    for (const tf of TARGET_FIELDS) {
      const savedHeader = saved[tf.key];
      if (
        !skipSaved &&
        savedHeader &&
        hdrs.includes(savedHeader) &&
        !used.has(savedHeader) &&
        isHeaderSemanticallyAllowed(tf.key, savedHeader)
      ) {
        next[tf.key] = savedHeader;
        used.add(savedHeader);
        continue;
      }
      const match = findBestHeaderForField(tf.key, hdrs, used);
      if (match) {
        next[tf.key] = match;
        used.add(match);
      }
    }
    setMapping(next);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      addToast({ title: 'File exceeds 25 MB limit', variant: 'error' });
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      if (rows.length === 0) {
        addToast({ title: 'Sheet is empty', variant: 'error' });
        return;
      }
      setFileName(file.name);
      setRawRows(rows);
      const headerSet = new Set<string>();
      rows.slice(0, 100).forEach((row) => {
        Object.keys(row).forEach((k) => {
          if (k && k.trim()) headerSet.add(k);
        });
      });
      const hdrs = Array.from(headerSet);
      setSourceHeaders(hdrs);
      autoDetectMapping(hdrs);
      addToast({ title: `Loaded ${rows.length} rows from ${file.name}`, variant: 'success' });
    } catch (err) {
      addToast({ title: 'Failed to parse file', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const downloadSampleTemplate = () => {
    const sampleRows = [
      {
        account_no: 'AC-10001',
        customer_name: 'Aarav Sharma',
        mobile: '9876543210',
        dpd: 45,
        outstanding_amount: 120000,
        due_amount: 18500,
        due_date: today,
        alt_mobile: '',
        email: 'aarav@example.com',
        state: 'MH',
        city: 'Mumbai',
        pincode: '400001',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Accounts');
    XLSX.writeFile(wb, 'portfolio-upload-template.xlsx');
  };

  const mappedRows = useMemo(() => {
    return rawRows.map((r) => {
      const out: Record<string, unknown> = {};
      for (const tf of TARGET_FIELDS) {
        const srcCol = mapping[tf.key];
        let val = srcCol ? r[srcCol] : '';
        if (tf.key === 'account_no') {
          val = normalizeAccountNo(val);
        } else if (tf.key === 'due_date') {
          const parsedDate = parseFlexibleDate(val);
          val = parsedDate === null ? String(val ?? '') : parsedDate;
        } else if (tf.key === 'outstanding_amount' || tf.key === 'due_amount' || tf.key === 'dpd') {
          const num = parseNumericAmount(val);
          val = Number.isFinite(num) ? num : val;
        } else if (val instanceof Date) {
          val = val.toISOString().slice(0, 10);
        }
        out[tf.key] = val;
      }
      const primMob = normalizePhone10(out.mobile);
      const altMob = normalizePhone10(out.alt_mobile);
      if (!/^\d{10}$/.test(primMob) && /^\d{10}$/.test(altMob)) {
        out.mobile = altMob;
      }
      return out;
    });
  }, [rawRows, mapping]);

  const accountNoStats = useMemo(() => {
    const col = mapping.account_no;
    if (!col || rawRows.length === 0) return null;
    const vals = rawRows.map((r) => normalizeAccountNo(r[col])).filter(Boolean);
    const total = vals.length;
    const uniqueSet = new Set(vals.map((v) => v.toLowerCase()));
    const unique = uniqueSet.size;
    const duplicates = total - unique;
    const uniquePct = total > 0 ? Math.round((unique / total) * 1000) / 10 : 100;

    let suggestions: Array<{ header: string; uniquePct: number; uniqueCount: number }> = [];
    if (uniquePct < 95 && rawRows.length > 0) {
      suggestions = sourceHeaders
        .filter((h) => h !== col)
        .map((h) => {
          const colVals = rawRows.map((r) => normalizeAccountNo(r[h])).filter(Boolean);
          if (colVals.length === 0) return { header: h, uniquePct: 0, uniqueCount: 0, score: 0 };
          const uniq = new Set(colVals.map((v) => v.toLowerCase())).size;
          const pct = Math.round((uniq / colVals.length) * 1000) / 10;
          const idAffinity = /account|loan|lan|agreement|contract|crn|id|no|num/i.test(h) ? 15 : 0;
          return { header: h, uniquePct: pct, uniqueCount: uniq, score: pct + idAffinity };
        })
        .filter((s) => s.uniquePct > uniquePct)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(({ header, uniquePct: pct, uniqueCount }) => ({ header, uniquePct: pct, uniqueCount }));
    }

    return { total, unique, duplicates, uniquePct, suggestions };
  }, [rawRows, mapping.account_no, sourceHeaders]);

  const validation = useMemo(() => {
    const errs: ValidationErrorRow[] = [];
    const seen = new Set<string>();
    const groupMeta = new Map<
      string,
      { count: number; firstSig: string; trueDupCount: number; partialDupCount: number }
    >();
    let validCount = 0;

    mappedRows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const ac = normalizeAccountNo(r.account_no);
      const name = String(r.customer_name ?? '').trim();
      const mob = normalizePhone10(r.mobile);
      const outAmt = parseNumericAmount(r.outstanding_amount);
      const dueAmt = parseNumericAmount(r.due_amount);
      const rawDueDate = r.due_date;
      const parsedDueDate = parseFlexibleDate(rawDueDate);

      let rowBad = false;
      if (!ac) {
        errs.push({ row: rowNum, field: 'account_no', message: 'Required account_no missing' });
        rowBad = true;
      } else {
        const key = ac.toLowerCase();
        const sig = `${name.toLowerCase()}|${mob}|${outAmt}|${dueAmt}|${parsedDueDate || ''}`;
        const existingGroup = groupMeta.get(key);
        if (!existingGroup) {
          groupMeta.set(key, { count: 1, firstSig: sig, trueDupCount: 0, partialDupCount: 0 });
        } else {
          existingGroup.count += 1;
          if (existingGroup.firstSig === sig) existingGroup.trueDupCount += 1;
          else existingGroup.partialDupCount += 1;
        }
        if (seen.has(key)) {
          if (duplicateStrategy === 'reject') {
            errs.push({ row: rowNum, accountNo: ac, field: 'account_no', message: 'Duplicate account_no in file' });
            rowBad = true;
          }
        } else {
          seen.add(key);
        }
      }
      if (!name) {
        errs.push({ row: rowNum, accountNo: ac, field: 'customer_name', message: 'Required customer_name missing' });
        rowBad = true;
      }
      const rawMobStr = String(r.mobile ?? '').trim();
      if (rawMobStr !== '' && !/^\d{10}$/.test(mob)) {
        errs.push({ row: rowNum, accountNo: ac, field: 'mobile', message: `Invalid 10-digit mobile (${rawMobStr})` });
        rowBad = true;
      }
      if (!Number.isFinite(outAmt) || outAmt < 0 || !Number.isFinite(dueAmt) || dueAmt < 0) {
        errs.push({ row: rowNum, accountNo: ac, field: 'amount', message: 'Negative or invalid amount' });
        rowBad = true;
      }
      if (parsedDueDate === null) {
        errs.push({ row: rowNum, accountNo: ac, field: 'due_date', message: `Invalid date (${String(rawDueDate ?? '')})` });
        rowBad = true;
      }
      if (!rowBad) validCount += 1;
    });

    let trueDupRows = 0;
    let partialDupRows = 0;
    let multiRowAccounts = 0;
    groupMeta.forEach((g) => {
      if (g.count > 1) {
        multiRowAccounts += 1;
        trueDupRows += g.trueDupCount;
        partialDupRows += g.partialDupCount;
      }
    });

    const resolvedValidCount =
      duplicateStrategy === 'keep_first' || duplicateStrategy === 'keep_last' || duplicateStrategy === 'merge_sum'
        ? Math.max(0, validCount - (trueDupRows + partialDupRows))
        : validCount;

    return {
      errors: errs,
      validCount: resolvedValidCount,
      failedCount: Math.max(0, mappedRows.length - validCount),
      duplicateSummary: {
        totalDuplicateRows: trueDupRows + partialDupRows,
        trueDupRows,
        partialDupRows,
        multiRowAccounts,
      },
    };
  }, [mappedRows, duplicateStrategy]);

  const downloadErrorReport = () => {
    const ws = XLSX.utils.json_to_sheet(validation.errors);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Errors');
    XLSX.writeFile(wb, 'portfolio-upload-errors.xlsx');
  };

  const handleConfirm = async () => {
    try {
      localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(mapping));
    } catch {
      // ignore
    }
    setSubmitting(true);
    setProgress(20);
    try {
      const res = await apiFetch<{
        job: { id: string; totalRows: number; successRows: number; failedRows: number; status: string };
        portfolio: PortfolioConfig;
      }>('/portfolio-settings/upload-jobs', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          portfolioId: mode === 'create_portfolio' ? undefined : existingPortfolioId,
          portfolio: details,
          fileName: fileName || 'manual-upload.xlsx',
          rows: mappedRows,
          importOnlyValid,
          duplicateStrategy,
        }),
      });

      // Poll until job completes
      let job = res.job;
      while (job.status === 'processing' || job.status === 'queued') {
        await new Promise((r) => setTimeout(r, 300));
        const poll = await apiFetch<{ job: typeof job }>(`/portfolio-settings/upload-jobs/${job.id}`);
        job = poll.job;
        setProgress(Math.min(95, Math.round(((job.successRows + job.failedRows) / Math.max(1, job.totalRows)) * 100)));
      }
      setProgress(100);
      setResultSummary({
        portfolioName: res.portfolio.name,
        total: job.totalRows,
        success: job.successRows,
        failed: job.failedRows,
      });
      addToast({ title: 'Portfolio upload completed', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Upload failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Create Portfolio"
        description="Multi-step portfolio onboarding with column mapping, row validation, and batch upload."
        breadcrumbs={['Portfolio Settings', 'Create Portfolio']}
      />

      <div className="flex flex-wrap gap-2 text-xs">
        {['1. Details', '2. Upload File', '3. Map Columns', '4. Validate', '5. Confirm'].map((label, idx) => (
          <Badge key={label} variant={step === idx + 1 ? 'primary' : step > idx + 1 ? 'success' : 'neutral'}>
            {label}
          </Badge>
        ))}
      </div>

      {resultSummary ? (
        <Card className="space-y-4 p-6 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
          <h2 className="text-lg font-semibold text-text">Portfolio Ready: {resultSummary.portfolioName}</h2>
          <div className="flex justify-center gap-6 text-xs">
            <span>Total Rows: <strong>{resultSummary.total}</strong></span>
            <span className="text-success-fg">Imported: <strong>{resultSummary.success}</strong></span>
            <span className="text-danger">Failed: <strong>{resultSummary.failed}</strong></span>
          </div>
          <div className="flex justify-center gap-3">
            <Link to="/portfolio-settings/list">
              <Button size="sm">View Portfolio List</Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setResultSummary(null);
                setStep(1);
                setRawRows([]);
              }}
            >
              Create Another
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="space-y-4 p-5 text-xs">
          {step === 1 && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3">
                {[
                  { id: 'create_portfolio', label: 'Create New Portfolio' },
                  { id: 'add_accounts', label: 'Add Accounts to Existing' },
                  { id: 'update_accounts', label: 'Update Existing by account_no' },
                ].map((m) => (
                  <label key={m.id} className="flex items-center gap-1.5 font-medium">
                    <input
                      type="radio"
                      checked={mode === m.id}
                      onChange={() => setMode(m.id as typeof mode)}
                    />
                    {m.label}
                  </label>
                ))}
              </div>

              {mode !== 'create_portfolio' ? (
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Target Portfolio *</label>
                  <select
                    value={existingPortfolioId}
                    onChange={(e) => setExistingPortfolioId(e.target.value)}
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    <option value="">
                      {portfolios.length === 0
                        ? 'No portfolios yet — choose "Create New Portfolio" above'
                        : 'Select Target Portfolio...'}
                    </option>
                    {portfolios.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-text-muted">Portfolio Name *</label>
                    <input
                      required
                      value={details.name}
                      onChange={(e) => setDetails((d) => ({ ...d, name: e.target.value }))}
                      placeholder="e.g., ICICI Auto Loan Q4"
                      className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-text-muted">Client Name</label>
                    <input
                      value={details.clientName}
                      onChange={(e) => setDetails((d) => ({ ...d, clientName: e.target.value }))}
                      placeholder="e.g., ICICI Bank"
                      className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-text-muted">Product Type</label>
                    <input
                      value={details.productType}
                      onChange={(e) => setDetails((d) => ({ ...d, productType: e.target.value }))}
                      className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-text-muted">Manual Format Template</label>
                    <select
                      value={details.manualFormatId}
                      onChange={(e) => setDetails((d) => ({ ...d, manualFormatId: e.target.value }))}
                      className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                    >
                      <option value="">Default Standard Format</option>
                      {manualFormats.map((mf) => (
                        <option key={mf.id} value={mf.id}>{mf.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-text-muted">Start Date</label>
                    <input
                      type="date"
                      value={details.startDate}
                      onChange={(e) => setDetails((d) => ({ ...d, startDate: e.target.value }))}
                      className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-text-muted">End Date</label>
                    <input
                      type="date"
                      value={details.endDate}
                      onChange={(e) => setDetails((d) => ({ ...d, endDate: e.target.value }))}
                      className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-medium text-text-muted">Description</label>
                    <textarea
                      rows={2}
                      value={details.description}
                      onChange={(e) => setDetails((d) => ({ ...d, description: e.target.value }))}
                      className="w-full rounded-control border border-border bg-bg-surface p-2"
                    />
                  </div>
                </div>
              )}
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => {
                    if (mode === 'create_portfolio' && details.name.trim().length < 2) {
                      addToast({ title: 'Portfolio name is required', variant: 'error' });
                      return;
                    }
                    if (mode !== 'create_portfolio' && !existingPortfolioId) {
                      addToast({ title: 'Select a target portfolio first', variant: 'error' });
                      return;
                    }
                    setStep(2);
                  }}
                >
                  Next: Upload Accounts
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-text-muted">Upload `.xlsx` or `.csv` (max 25 MB, up to 100k rows).</p>
                <Button size="sm" variant="outline" onClick={downloadSampleTemplate}>
                  <Download className="h-3.5 w-3.5" /> Download Sample Template
                </Button>
              </div>
              <div className="rounded-card border-2 border-dashed border-border p-8 text-center">
                <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-primary" />
                <p className="mb-3 font-medium text-text">
                  {fileName ? `${fileName} (${rawRows.length} rows ready)` : 'Select an Excel or CSV file'}
                </p>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-control bg-primary px-4 py-2 text-xs font-medium text-white">
                  <Upload className="h-3.5 w-3.5" /> Choose File
                  <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileUpload} />
                </label>
              </div>
              <div className="flex justify-between">
                <Button size="sm" variant="outline" onClick={() => setStep(1)}>Back</Button>
                <Button size="sm" disabled={rawRows.length === 0} onClick={() => setStep(3)}>
                  Next: Map Columns
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-text-muted">Map your file columns to Solvance account fields (auto-detected &amp; saved).</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      autoDetectMapping(sourceHeaders, true);
                      addToast({ title: 'Columns re-detected cleanly', variant: 'success' });
                    }}
                  >
                    Auto-Detect Columns
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setMapping((prev) => {
                        const cleaned: Record<string, string> = {};
                        TARGET_FIELDS.filter((f) => f.required).forEach((f) => {
                          if (prev[f.key]) cleaned[f.key] = prev[f.key];
                        });
                        return cleaned;
                      })
                    }
                  >
                    Clear Optional
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {TARGET_FIELDS.map((tf) => {
                  const chosen = mapping[tf.key] || '';
                  const samples = chosen
                    ? rawRows
                        .slice(0, 3)
                        .map((r) => String(r[chosen] ?? '').trim())
                        .filter(Boolean)
                        .slice(0, 2)
                    : [];
                  return (
                    <div key={tf.key} className="rounded-control border border-border p-2.5">
                      <label className="mb-1 flex items-center justify-between font-medium text-text">
                        <span>{tf.label}</span>
                        {!tf.required && chosen && (
                          <button
                            type="button"
                            onClick={() => setMapping((m) => ({ ...m, [tf.key]: '' }))}
                            className="text-[10px] font-normal text-primary hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </label>
                      <select
                        aria-label={tf.label}
                        value={chosen}
                        onChange={(e) => setMapping((m) => ({ ...m, [tf.key]: e.target.value }))}
                        className="min-h-[34px] w-full rounded-control border border-border bg-bg-surface px-2"
                      >
                        <option value="">-- Not Mapped --</option>
                        {sourceHeaders.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                      <p className="mt-1 truncate text-[10px] text-text-muted">
                        {samples.length > 0 ? `Sample: ${samples.join(' | ')}` : 'Optional / unmapped'}
                      </p>
                    </div>
                  );
                })}
              </div>
              {accountNoStats && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3 rounded-control border border-border bg-bg-subtle/40 px-3 py-2 text-[11px]">
                    <span>
                      <strong>{mapping.account_no}</strong> stats:
                    </span>
                    <span>Total rows: <strong>{accountNoStats.total}</strong></span>
                    <span>Unique values: <strong>{accountNoStats.unique}</strong></span>
                    <span>Duplicates: <strong>{accountNoStats.duplicates}</strong></span>
                    <Badge variant={accountNoStats.uniquePct >= 95 ? 'success' : 'warning'}>
                      {accountNoStats.uniquePct}% unique
                    </Badge>
                  </div>
                  {accountNoStats.uniquePct < 95 && (
                    <div className="space-y-2 rounded-control border border-warning/30 bg-warning-soft p-3 text-xs text-warning-fg">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <p>
                          <strong>Account No</strong> has <strong>{accountNoStats.duplicates}</strong> duplicate values across{' '}
                          <strong>{accountNoStats.total}</strong> rows. You may have mapped the wrong column, or this file has multiple rows per account.
                        </p>
                      </div>
                      {accountNoStats.suggestions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pl-6">
                          <span className="text-[11px] font-medium">More unique columns in this file:</span>
                          {accountNoStats.suggestions.map((s) => (
                            <Button
                              key={s.header}
                              size="sm"
                              variant="outline"
                              onClick={() => setMapping((m) => ({ ...m, account_no: s.header }))}
                            >
                              Use &ldquo;{s.header}&rdquo; ({s.uniquePct}% unique)
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-between">
                <Button size="sm" variant="outline" onClick={() => setStep(2)}>Back</Button>
                <Button
                  size="sm"
                  onClick={() => {
                    const missingReq = TARGET_FIELDS.filter((f) => f.required && !mapping[f.key]).map((f) => f.key);
                    if (missingReq.length > 0) {
                      addToast({
                        title: 'Map required columns first',
                        description: `Missing: ${missingReq.join(', ')}`,
                        variant: 'error',
                      });
                      return;
                    }
                    setStep(4);
                  }}
                >
                  Next: Validate Rows
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4">
                  <Badge variant="success">Valid Rows: {validation.validCount}</Badge>
                  <Badge variant={validation.errors.length > 0 ? 'danger' : 'neutral'}>
                    Errors: {validation.errors.length}
                  </Badge>
                </div>
                {validation.errors.length > 0 && (
                  <Button size="sm" variant="outline" onClick={downloadErrorReport}>
                    <Download className="h-3.5 w-3.5" /> Download Error Report (xlsx)
                  </Button>
                )}
              </div>

              {validation.duplicateSummary.totalDuplicateRows > 0 && (
                <div className="space-y-2 rounded-control border border-warning/30 bg-warning-soft/50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-text">
                      Detected {validation.duplicateSummary.totalDuplicateRows} duplicate row(s) across{' '}
                      {validation.duplicateSummary.multiRowAccounts} account(s)
                      {' '}(True duplicates: {validation.duplicateSummary.trueDupRows}, Partial/multi-row: {validation.duplicateSummary.partialDupRows})
                    </span>
                    <select
                      aria-label="Duplicate handling strategy"
                      value={duplicateStrategy}
                      onChange={(e) => setDuplicateStrategy(e.target.value as typeof duplicateStrategy)}
                      className="min-h-[34px] rounded-control border border-border bg-bg-surface px-2.5 text-xs"
                    >
                      <option value="keep_first">Keep first row per account (skip duplicates)</option>
                      <option value="keep_last">Keep latest row per account</option>
                      <option value="merge_sum">Merge per account (sum amounts, max DPD)</option>
                      <option value="keep_all_suffixed">Import all rows (suffix -2, -3...)</option>
                      <option value="reject">Reject duplicates as errors</option>
                    </select>
                  </div>
                </div>
              )}

              {validation.errors.length > 0 && (
                <div className="max-h-56 overflow-auto rounded-control border border-danger/30 bg-danger-soft/20 p-2">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="py-1 pr-2">Row</th>
                        <th className="py-1 pr-2">Account No</th>
                        <th className="py-1 pr-2">Field</th>
                        <th className="py-1">Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {validation.errors.slice(0, 100).map((err, i) => (
                        <tr key={i}>
                          <td className="py-1 pr-2 font-mono">{err.row}</td>
                          <td className="py-1 pr-2 font-mono">{err.accountNo || '-'}</td>
                          <td className="py-1 pr-2">{err.field}</td>
                          <td className="py-1 text-danger">{err.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={importOnlyValid}
                  onChange={(e) => setImportOnlyValid(e.target.checked)}
                />
                Import only valid rows (skip rows with validation errors)
              </label>

              <div className="flex justify-between">
                <Button size="sm" variant="outline" onClick={() => setStep(3)}>Back</Button>
                <Button
                  size="sm"
                  disabled={validation.validCount === 0 || (!importOnlyValid && validation.errors.length > 0)}
                  onClick={() => setStep(5)}
                >
                  Next: Confirm
                </Button>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div className="rounded-control border border-border bg-bg-subtle/40 p-4 space-y-1">
                <p><strong>Mode:</strong> {mode}</p>
                <p><strong>Portfolio:</strong> {mode === 'create_portfolio' ? details.name : portfolios.find((p) => p.id === existingPortfolioId)?.name}</p>
                <p><strong>File:</strong> {fileName} ({rawRows.length} total, {validation.validCount} valid, {validation.failedCount} invalid)</p>
              </div>
              {validation.duplicateSummary.totalDuplicateRows > 0 && (
                <div className="space-y-2 rounded-control border border-warning/30 bg-warning-soft/50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-text">
                      Detected {validation.duplicateSummary.totalDuplicateRows} duplicate row(s) across{' '}
                      {validation.duplicateSummary.multiRowAccounts} account(s)
                      {' '}(True duplicates: {validation.duplicateSummary.trueDupRows}, Partial/multi-row: {validation.duplicateSummary.partialDupRows})
                    </span>
                    <select
                      aria-label="Duplicate handling strategy"
                      value={duplicateStrategy}
                      onChange={(e) => setDuplicateStrategy(e.target.value as typeof duplicateStrategy)}
                      className="min-h-[34px] rounded-control border border-border bg-bg-surface px-2.5 text-xs"
                    >
                      <option value="keep_first">Keep first row per account (skip duplicates)</option>
                      <option value="keep_last">Keep latest row per account</option>
                      <option value="merge_sum">Merge per account (sum amounts, max DPD)</option>
                      <option value="keep_all_suffixed">Import all rows (suffix -2, -3...)</option>
                      <option value="reject">Reject duplicates as errors</option>
                    </select>
                  </div>
                </div>
              )}

              {validation.errors.length > 0 && (
                <div className="flex items-center gap-2 rounded-control bg-warning-soft px-3 py-2 text-warning-fg">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{validation.errors.length} invalid row(s) will be skipped.</span>
                </div>
              )}
              {submitting && (
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-bg-subtle">
                    <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
                  </div>
                  <p className="text-[11px] text-text-muted">Importing batch... {progress}%</p>
                </div>
              )}
              <div className="flex justify-between">
                <Button size="sm" variant="outline" disabled={submitting} onClick={() => setStep(4)}>Back</Button>
                <Button size="sm" disabled={submitting} onClick={handleConfirm}>
                  {submitting ? 'Importing...' : 'Confirm & Import'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

export function SetValuesPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [portfolioId, setPortfolioId] = useState('');
  const [copyFromId, setCopyFromId] = useState('');
  const [history, setHistory] = useState<{ id: string; changedBy: string; changedAt: string; changes: Record<string, unknown> }[]>([]);
  const [form, setForm] = useState({
    targetCollectionAmount: 500000,
    targetPercent: 75,
    dpdRangeMin: 0,
    dpdRangeMax: 180,
    bucketLabel: 'B1 (31-60)',
    callAttemptsPerDay: 3,
    maxAttemptsPerAccount: 15,
    callingHoursStart: '09:00',
    callingHoursEnd: '19:00',
    priorityWeight: 1,
    ptpValidityDays: 3,
  });

  const loadPortfolios = useCallback(async () => {
    const res = await apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolio-settings/portfolios?pageSize=200');
    setPortfolios(res.portfolios);
    if (!portfolioId && res.portfolios[0]) setPortfolioId(res.portfolios[0].id);
  }, [portfolioId]);

  useEffect(() => {
    loadPortfolios().catch(() => {});
  }, [loadPortfolios]);

  const loadValues = useCallback(async (pid: string) => {
    if (!pid) return;
    const res = await apiFetch<{ values: PortfolioValuesConfig | null; history: typeof history }>(
      `/portfolio-settings/values/${pid}`,
    );
    if (res.values) {
      setForm({
        targetCollectionAmount: res.values.targetCollectionAmount,
        targetPercent: res.values.targetPercent,
        dpdRangeMin: res.values.dpdRangeMin,
        dpdRangeMax: res.values.dpdRangeMax,
        bucketLabel: res.values.bucketLabel,
        callAttemptsPerDay: res.values.callAttemptsPerDay,
        maxAttemptsPerAccount: res.values.maxAttemptsPerAccount,
        callingHoursStart: res.values.callingHoursStart,
        callingHoursEnd: res.values.callingHoursEnd,
        priorityWeight: res.values.priorityWeight,
        ptpValidityDays: res.values.ptpValidityDays,
      });
    }
    setHistory(res.history || []);
  }, []);

  useEffect(() => {
    if (portfolioId) loadValues(portfolioId).catch(() => {});
  }, [portfolioId, loadValues]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portfolioId) return;
    try {
      const res = await apiFetch<{ history: typeof history }>(`/portfolio-settings/values/${portfolioId}`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setHistory(res.history || []);
      addToast({ title: 'Portfolio values saved', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Save failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleCopy = async () => {
    if (!portfolioId || !copyFromId) return;
    try {
      await apiFetch(`/portfolio-settings/values/${portfolioId}/copy`, {
        method: 'POST',
        body: JSON.stringify({ sourcePortfolioId: copyFromId }),
      });
      await loadValues(portfolioId);
      addToast({ title: 'Copied values from selected portfolio', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Copy failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Set Values"
        description="Configure collection targets, DPD ranges, calling limits, and priority weights."
        breadcrumbs={['Portfolio Settings', 'Set Values']}
      />

      <Card className="space-y-4 p-5 text-xs">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-[240px]">
            <label className="mb-1 block font-medium text-text-muted">Select Portfolio</label>
            <select
              value={portfolioId}
              onChange={(e) => setPortfolioId(e.target.value)}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            >
              {portfolios.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <select
              value={copyFromId}
              onChange={(e) => setCopyFromId(e.target.value)}
              className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3"
            >
              <option value="">Copy from portfolio...</option>
              {portfolios.filter((p) => p.id !== portfolioId).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={handleCopy} disabled={!copyFromId}>
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
          </div>
        </div>

        <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block font-medium text-text-muted">Target Collection Amount (₹)</label>
            <input
              type="number"
              value={form.targetCollectionAmount}
              onChange={(e) => setForm((f) => ({ ...f, targetCollectionAmount: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Target %</label>
            <input
              type="number"
              value={form.targetPercent}
              onChange={(e) => setForm((f) => ({ ...f, targetPercent: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Bucket Label</label>
            <input
              value={form.bucketLabel}
              onChange={(e) => setForm((f) => ({ ...f, bucketLabel: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">DPD Min</label>
            <input
              type="number"
              value={form.dpdRangeMin}
              onChange={(e) => setForm((f) => ({ ...f, dpdRangeMin: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">DPD Max</label>
            <input
              type="number"
              value={form.dpdRangeMax}
              onChange={(e) => setForm((f) => ({ ...f, dpdRangeMax: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Call Attempts / Day</label>
            <input
              type="number"
              value={form.callAttemptsPerDay}
              onChange={(e) => setForm((f) => ({ ...f, callAttemptsPerDay: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Max Attempts / Account</label>
            <input
              type="number"
              value={form.maxAttemptsPerAccount}
              onChange={(e) => setForm((f) => ({ ...f, maxAttemptsPerAccount: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Calling Hours Start</label>
            <input
              type="time"
              value={form.callingHoursStart}
              onChange={(e) => setForm((f) => ({ ...f, callingHoursStart: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Calling Hours End</label>
            <input
              type="time"
              value={form.callingHoursEnd}
              onChange={(e) => setForm((f) => ({ ...f, callingHoursEnd: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Priority Weight</label>
            <input
              type="number"
              value={form.priorityWeight}
              onChange={(e) => setForm((f) => ({ ...f, priorityWeight: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">PTP Validity (Days)</label>
            <input
              type="number"
              value={form.ptpValidityDays}
              onChange={(e) => setForm((f) => ({ ...f, ptpValidityDays: Number(e.target.value) }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
            <Button type="submit" size="sm">
              <Save className="h-3.5 w-3.5" /> Save Values
            </Button>
          </div>
        </form>
      </Card>

      {history.length > 0 && (
        <Card className="p-4 text-xs">
          <h3 className="mb-2 font-semibold text-text">Change History</h3>
          <div className="space-y-1.5">
            {history.slice(0, 10).map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between border-b border-border py-1.5">
                <span className="font-medium text-text">{h.changedBy}</span>
                <span className="text-text-muted">{Object.keys(h.changes).join(', ')}</span>
                <span className="font-mono text-[11px] text-text-muted">{new Date(h.changedAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
