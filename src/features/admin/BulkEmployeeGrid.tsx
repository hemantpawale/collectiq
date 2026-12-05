import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Plus, Sparkles, Upload, X } from 'lucide-react';
import { Badge, Button } from '@/components/ui/Primitives';

export interface BulkEmployeeDraft {
  key: string;
  employeeCode: string;
  name: string;
  email: string;
  password: string;
  role: 'Employee' | 'Manager' | 'FOS';
}

interface BulkEmployeeGridProps {
  rows: BulkEmployeeDraft[];
  onChange: (rows: BulkEmployeeDraft[]) => void;
  inheritedDid: string;
  maxAdditionalSeats?: number;
  defaultDomain?: string;
  onError?: (msg: string) => void;
}

function nextEmpCode(index: number): string {
  return `EMP-${String(index + 1).padStart(3, '0')}`;
}

export function BulkEmployeeGrid({
  rows,
  onChange,
  inheritedDid,
  maxAdditionalSeats,
  defaultDomain = 'agency.com',
  onError,
}: BulkEmployeeGridProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [genCount, setGenCount] = useState(5);
  const [genPrefix, setGenPrefix] = useState('agent');
  const [genDomain, setGenDomain] = useState(defaultDomain);
  const [sharedPassword, setSharedPassword] = useState('Agent@12345');

  const effectiveDomain = genDomain.trim() || defaultDomain;

  const handleAddRow = () => {
    if (maxAdditionalSeats !== undefined && rows.length >= maxAdditionalSeats) {
      onError?.(`Seat limit reached: at most ${maxAdditionalSeats} employee seats available.`);
      return;
    }
    const idx = rows.length;
    onChange([
      ...rows,
      {
        key: `row-${Date.now()}-${idx}`,
        employeeCode: nextEmpCode(idx),
        name: '',
        email: '',
        password: sharedPassword,
        role: 'Employee',
      },
    ]);
  };

  const handleAutoGenerate = () => {
    const count = Math.max(1, Math.min(200, Number(genCount) || 1));
    if (maxAdditionalSeats !== undefined && rows.length + count > maxAdditionalSeats) {
      onError?.(
        `Cannot add ${count} employees: only ${Math.max(0, maxAdditionalSeats - rows.length)} seat(s) remaining.`,
      );
      return;
    }
    const prefix = (genPrefix.trim() || 'agent').toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const domain = effectiveDomain.toLowerCase().replace(/^@/, '');
    const startIdx = rows.length;
    const generated: BulkEmployeeDraft[] = Array.from({ length: count }, (_, i) => {
      const num = startIdx + i + 1;
      const padded = String(num).padStart(2, '0');
      return {
        key: `gen-${Date.now()}-${num}`,
        employeeCode: nextEmpCode(startIdx + i),
        name: `Agent ${padded}`,
        email: `${prefix}${padded}@${domain}`,
        password: sharedPassword || 'Agent@12345',
        role: 'Employee',
      };
    });
    onChange([...rows, ...generated]);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        onError?.('Uploaded file has no sheets.');
        return;
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
        defval: '',
      });
      if (!rawRows.length) {
        onError?.('Uploaded file is empty.');
        return;
      }
      const imported: BulkEmployeeDraft[] = [];
      for (let i = 0; i < rawRows.length; i += 1) {
        const r = rawRows[i];
        const normMap = new Map<string, string>();
        for (const [k, v] of Object.entries(r)) {
          normMap.set(k.toLowerCase().replace(/[^a-z0-9]/g, ''), String(v ?? '').trim());
        }
        const empCode =
          normMap.get('empid') || normMap.get('employeecode') || normMap.get('code') || nextEmpCode(rows.length + i);
        const name = normMap.get('empname') || normMap.get('fullname') || normMap.get('name') || '';
        const email = normMap.get('email') || normMap.get('loginemail') || '';
        const pwd = normMap.get('password') || sharedPassword || 'Agent@12345';
        const roleRaw = (normMap.get('role') || 'Employee').toLowerCase();
        const role: BulkEmployeeDraft['role'] =
          roleRaw === 'manager' ? 'Manager' : roleRaw === 'fos' ? 'FOS' : 'Employee';
        if (!name && !email) continue;
        imported.push({
          key: `imp-${Date.now()}-${i}`,
          employeeCode: empCode,
          name: name || email.split('@')[0],
          email,
          password: pwd,
          role,
        });
      }
      if (!imported.length) {
        onError?.('No valid employee rows found. Expected columns: Emp ID, Emp Name, Email, Role, Password.');
        return;
      }
      if (maxAdditionalSeats !== undefined && rows.length + imported.length > maxAdditionalSeats) {
        onError?.(
          `Import has ${imported.length} rows, but only ${Math.max(0, maxAdditionalSeats - rows.length)} seat(s) remain in this plan.`,
        );
        return;
      }
      onChange([...rows, ...imported]);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to parse CSV/Excel file');
    }
  };

  const handleDownloadTemplate = () => {
    const sample = [
      'Emp ID,Emp Name,Email,Role,Password',
      `EMP-001,Aarav Sharma,agent01@${effectiveDomain},Employee,Agent@12345`,
      `EMP-002,Priya Nair,agent02@${effectiveDomain},Manager,Agent@12345`,
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'employees-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateRow = (key: string, patch: Partial<BulkEmployeeDraft>) => {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRow = (key: string) => {
    onChange(rows.filter((r) => r.key !== key));
  };

  return (
    <div className="space-y-3 rounded-card border border-border bg-bg-subtle/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-text">
            Initial Employees / Sub-Accounts ({rows.length}
            {maxAdditionalSeats !== undefined ? ` / ${maxAdditionalSeats} max` : ''})
          </p>
          <p className="text-[11px] text-text-muted">
            All employees automatically inherit the agency&apos;s VOBIZ Calling DID:{' '}
            <span className="font-mono font-semibold text-text">
              {inheritedDid || 'Unassigned'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" onClick={handleAddRow}>
            <Plus className="h-3.5 w-3.5" /> Add Employee Row
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" /> Upload CSV / Excel
          </Button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-[11px] font-medium text-primary hover:underline"
          >
            <Download className="h-3 w-3" /> Sample CSV
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={handleFileImport}
          />
        </div>
      </div>

      {/* Auto-Generate N Employees Quick-Fill */}
      <div className="flex flex-wrap items-end gap-2 rounded-control border border-border bg-bg-surface p-2.5 text-[11px]">
        <div>
          <label className="mb-0.5 block font-medium text-text-muted">Count</label>
          <input
            type="number"
            min={1}
            max={200}
            value={genCount}
            onChange={(e) => setGenCount(Number(e.target.value))}
            className="min-h-[32px] w-16 rounded-control border border-border bg-bg-surface px-2 text-xs"
          />
        </div>
        <div>
          <label className="mb-0.5 block font-medium text-text-muted">Email Prefix</label>
          <input
            value={genPrefix}
            onChange={(e) => setGenPrefix(e.target.value)}
            placeholder="agent"
            className="min-h-[32px] w-24 rounded-control border border-border bg-bg-surface px-2 text-xs"
          />
        </div>
        <div>
          <label className="mb-0.5 block font-medium text-text-muted">Email Domain</label>
          <input
            value={genDomain}
            onChange={(e) => setGenDomain(e.target.value)}
            placeholder={defaultDomain}
            className="min-h-[32px] w-36 rounded-control border border-border bg-bg-surface px-2 text-xs"
          />
        </div>
        <div className="flex-1 min-w-[140px]">
          <label className="mb-0.5 block font-medium text-text-muted">Default Password</label>
          <input
            type="text"
            autoComplete="off"
            value={sharedPassword}
            onChange={(e) => setSharedPassword(e.target.value)}
            placeholder="Agent@12345"
            className="min-h-[32px] w-full rounded-control border border-border bg-bg-surface px-2 font-mono text-xs"
          />
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={handleAutoGenerate}>
          <Sparkles className="h-3.5 w-3.5" /> Auto-Generate {genCount} Employees
        </Button>
      </div>

      {rows.length > 0 && (
        <div className="max-h-64 overflow-auto rounded-control border border-border bg-bg-surface">
          <table className="w-full text-left text-[11px]">
            <thead className="sticky top-0 z-10 border-b border-border bg-bg-subtle text-text-muted">
              <tr>
                <th className="px-2 py-1.5 font-medium">Emp. ID</th>
                <th className="px-2 py-1.5 font-medium">Emp. Name *</th>
                <th className="px-2 py-1.5 font-medium">Login Email *</th>
                <th className="px-2 py-1.5 font-medium">Password *</th>
                <th className="px-2 py-1.5 font-medium">Role</th>
                <th className="px-2 py-1.5 font-medium">Assigned Calling DID</th>
                <th className="px-2 py-1.5 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="p-1.5">
                    <input
                      value={row.employeeCode}
                      onChange={(e) => updateRow(row.key, { employeeCode: e.target.value })}
                      className="min-h-[30px] w-20 rounded border border-border bg-bg-surface px-1.5 font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      required
                      placeholder="Full Name"
                      value={row.name}
                      onChange={(e) => updateRow(row.key, { name: e.target.value })}
                      className="min-h-[30px] w-32 rounded border border-border bg-bg-surface px-2 text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      required
                      type="email"
                      autoComplete="off"
                      placeholder={`emp@${effectiveDomain}`}
                      value={row.email}
                      onChange={(e) => updateRow(row.key, { email: e.target.value })}
                      className="min-h-[30px] w-44 rounded border border-border bg-bg-surface px-2 text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      required
                      type="text"
                      autoComplete="new-password"
                      value={row.password}
                      onChange={(e) => updateRow(row.key, { password: e.target.value })}
                      className="min-h-[30px] w-28 rounded border border-border bg-bg-surface px-2 font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <select
                      value={row.role}
                      onChange={(e) =>
                        updateRow(row.key, { role: e.target.value as BulkEmployeeDraft['role'] })
                      }
                      className="min-h-[30px] rounded border border-border bg-bg-surface px-1.5 text-[11px]"
                    >
                      <option value="Employee">Employee</option>
                      <option value="Manager">Manager</option>
                      <option value="FOS">FOS</option>
                    </select>
                  </td>
                  <td className="p-1.5">
                    <Badge variant={inheritedDid ? 'primary' : 'neutral'} className="font-mono text-[10px]">
                      {inheritedDid || 'Unassigned'}
                    </Badge>
                  </td>
                  <td className="p-1.5 text-right">
                    <button
                      type="button"
                      aria-label={`Remove ${row.employeeCode}`}
                      onClick={() => removeRow(row.key)}
                      className="rounded p-1 text-text-muted hover:bg-danger-soft hover:text-danger"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
