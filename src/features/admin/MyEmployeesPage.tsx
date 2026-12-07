import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Lock,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { Agency, SafeUser } from '@/types';

interface EmployeeRow extends SafeUser {
  assignedCallingNumber?: string | null;
}

const EMPLOYEE_COLUMNS: Array<{
  key: string;
  label: string;
  hint?: string;
  align?: 'left' | 'right';
  minWidth?: string;
  locked?: boolean;
}> = [
  { key: 'employee', label: 'Employee', minWidth: 'min-w-[180px]' },
  { key: 'role', label: 'Role & Team', minWidth: 'min-w-[120px]' },
  {
    key: 'mobile',
    label: 'Personal Mobile',
    hint: 'Editable by Agency Admin',
    minWidth: 'min-w-[130px]',
  },
  {
    key: 'address',
    label: 'Address',
    hint: 'Editable by Agency Admin',
    minWidth: 'min-w-[160px]',
  },
  {
    key: 'softphone',
    label: 'Softphone Number',
    hint: 'Locked — Managed by Platform Super Admin',
    minWidth: 'min-w-[160px]',
    locked: true,
  },
  {
    key: 'crud',
    label: 'Files / Data CRUD',
    hint: 'Toggle upload and delete permissions',
    minWidth: 'min-w-[130px]',
  },
  { key: 'status', label: 'Status', minWidth: 'min-w-[90px]' },
  { key: 'actions', label: 'Actions', align: 'right', minWidth: 'min-w-[110px]' },
];

export function MyEmployeesPage() {
  const currentUser = useAuthStore((s) => s.user);
  const addToast = useUIStore((s) => s.addToast);
  const isAgencyAdmin =
    currentUser?.role === 'Agency Admin' || currentUser?.role === 'Admin';

  const [agency, setAgency] = useState<Agency | null>(null);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    personalMobile: '',
    address: '',
    team: '',
    active: true,
    canUploadAndDelete: true,
  });
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    email: '',
    role: 'Agent' as 'Manager' | 'Agent' | 'FOS' | 'Employee',
    team: 'Operations',
    password: '',
    canUploadAndDelete: true,
  });

  const load = useCallback(async () => {
    if (!isAgencyAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ agency: Agency | null; employees: EmployeeRow[] }>(
        '/agency/employees',
      );
      setAgency(res.agency);
      setEmployees(res.employees);
    } catch (err) {
      addToast({
        title: 'Unable to load agency employees',
        description: err instanceof Error ? err.message : 'Access restricted',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [isAgencyAdmin, addToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (statusFilter === 'active' && !emp.active) return false;
      if (statusFilter === 'inactive' && emp.active) return false;
      if (!q) return true;
      return (
        emp.name.toLowerCase().includes(q) ||
        emp.email.toLowerCase().includes(q) ||
        emp.role.toLowerCase().includes(q) ||
        (emp.team || '').toLowerCase().includes(q)
      );
    });
  }, [employees, searchQuery, statusFilter]);

  const toggleCrudPermission = async (emp: EmployeeRow) => {
    const next = !(emp.canUploadAndDelete !== false);
    await apiFetch(`/agency/employees/${emp.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ canUploadAndDelete: next }),
    });
    addToast({
      title: next
        ? `Enabled file upload/delete for ${emp.name}`
        : `Restricted file upload/delete for ${emp.name}`,
      variant: 'success',
    });
    await load();
  };

  const removeEmployee = async (emp: EmployeeRow) => {
    if (!window.confirm(`Remove employee "${emp.name}"?`)) return;
    await apiFetch(`/agency/employees/${emp.id}`, { method: 'DELETE' });
    addToast({ title: 'Employee removed', variant: 'success' });
    await load();
  };

  if (!isAgencyAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="My Employees" breadcrumbs={['System', 'My Employees']} />
        <Card className="flex items-center gap-3 border-danger/30 bg-danger-soft p-5 text-sm text-danger-fg">
          <Lock className="h-5 w-5 shrink-0" />
          <span>Access restricted: Only Agency Admins can manage agency employee profiles.</span>
        </Card>
      </div>
    );
  }

  const startEdit = (emp: EmployeeRow) => {
    setEditingId(emp.id);
    setEditForm({
      name: emp.name,
      personalMobile: emp.personalMobile || '',
      address: emp.address || '',
      team: emp.team || '',
      active: emp.active,
      canUploadAndDelete: emp.canUploadAndDelete !== false,
    });
  };

  const saveEdit = async (empId: string) => {
    try {
      const res = await apiFetch<{ employee: EmployeeRow }>(`/agency/employees/${empId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name,
          personalMobile: editForm.personalMobile,
          address: editForm.address,
          team: editForm.team,
          active: editForm.active,
        }),
      });
      setEmployees((prev) => prev.map((e) => (e.id === empId ? res.employee : e)));
      setEditingId(null);
      addToast({ title: 'Employee profile updated', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div data-tour="employees-header" className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="My Employees & Team" breadcrumbs={['System', 'My Employees']} />
        <Button size="sm" onClick={() => setAddOpen((v) => !v)}>
          <Plus className="h-4 w-4" />
          Add Employee
        </Button>
      </div>

      {addOpen && (
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-text">Add New Agency Employee</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAdding(true);
              try {
                await apiFetch('/agency/employees', {
                  method: 'POST',
                  body: JSON.stringify(addForm),
                });
                addToast({ title: 'Employee added', variant: 'success' });
                setAddOpen(false);
                setAddForm({
                  name: '',
                  email: '',
                  role: 'Agent',
                  team: 'Operations',
                  password: '',
                  canUploadAndDelete: true,
                });
                await load();
              } catch (err) {
                addToast({
                  title: 'Unable to add employee',
                  description: err instanceof Error ? err.message : 'Error',
                  variant: 'error',
                });
              } finally {
                setAdding(false);
              }
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <input
              type="text"
              required
              placeholder="Full Name"
              value={addForm.name}
              onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
            <input
              type="email"
              required
              placeholder="Email Address"
              value={addForm.email}
              onChange={(e) => setAddForm((f) => ({ ...f, email: e.target.value }))}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
            <select
              aria-label="Employee role"
              value={addForm.role}
              onChange={(e) =>
                setAddForm((f) => ({
                  ...f,
                  role: e.target.value as 'Manager' | 'Agent' | 'FOS' | 'Employee',
                }))
              }
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="Agent">Agent</option>
              <option value="FOS">FOS</option>
              <option value="Manager">Manager</option>
              <option value="Employee">Employee</option>
            </select>
            <input
              type="text"
              required
              placeholder="Team / Zone"
              value={addForm.team}
              onChange={(e) => setAddForm((f) => ({ ...f, team: e.target.value }))}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Initial Password (min 6 chars)"
              value={addForm.password}
              onChange={(e) => setAddForm((f) => ({ ...f, password: e.target.value }))}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
            <label className="flex items-center gap-2 rounded-control border border-border bg-bg px-3 text-xs font-medium text-text">
              <input
                type="checkbox"
                checked={addForm.canUploadAndDelete}
                onChange={(e) =>
                  setAddForm((f) => ({ ...f, canUploadAndDelete: e.target.checked }))
                }
              />
              Allow Upload &amp; Delete Files
            </label>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={adding}>
                {adding ? 'Adding...' : 'Create Employee'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {agency && (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-text">{agency.agencyName}</h2>
              <p className="text-xs text-text-muted">
                {agency.registrationNumber || agency.id} • {employees.length} / {agency.maxSeats} seats
              </p>
            </div>
          </div>
          <Badge variant={agency.status === 'active' ? 'success' : 'danger'}>
            Agency {agency.status}
          </Badge>
        </Card>
      )}

      <Card className="flex items-center gap-3 border-border bg-bg-muted/60 p-4 text-xs text-text-secondary">
        <Lock className="h-4 w-4 shrink-0 text-primary" />
        <span>
          Calling numbers are managed by the Platform Super Admin. Contact Super Admin to assign, change, or remove calling numbers. You can update your team&apos;s personal HR details below.
        </span>
      </Card>

      <Card className="overflow-hidden p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text">
            <UserCheck className="h-4 w-4 text-primary" />
            Agency Staff Directory ({filteredEmployees.length}
            {filteredEmployees.length !== employees.length ? ` of ${employees.length}` : ''})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-text-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, team..."
                aria-label="Search agency staff"
                className="h-8 w-48 rounded-lg border border-border bg-bg-surface pl-8 pr-2.5 text-xs text-text placeholder:text-text-muted focus:border-primary focus:outline-none sm:w-56"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              aria-label="Filter staff by status"
              className="h-8 rounded-lg border border-border bg-bg-surface px-2.5 text-xs text-text focus:border-primary focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            <div className="h-9 w-full animate-pulse rounded-lg bg-bg-muted" />
            <div className="h-9 w-full animate-pulse rounded-lg bg-bg-muted" />
            <div className="h-9 w-2/3 animate-pulse rounded-lg bg-bg-muted" />
          </div>
        ) : filteredEmployees.length === 0 ? (
          <EmptyState
            title={employees.length === 0 ? 'No employees yet' : 'No matching employees'}
            description={
              employees.length === 0
                ? 'Add your first agency employee to manage roles, permissions, and calling numbers.'
                : 'Try adjusting your search query or status filter.'
            }
          />
        ) : (
          <>
            {/* Mobile card layout */}
            <div className="space-y-3 md:hidden">
              {filteredEmployees.map((emp) => {
                const isEditing = editingId === emp.id;
                return (
                  <div
                    key={emp.id}
                    className="rounded-xl border border-border bg-bg-muted/30 p-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.name}
                            onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                            className="w-full rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                          />
                        ) : (
                          <>
                            <p className="truncate font-semibold text-text" title={emp.name}>
                              {emp.name}
                            </p>
                            <p className="truncate text-[11px] text-text-muted" title={emp.email}>
                              {emp.email}
                            </p>
                          </>
                        )}
                      </div>
                      <Badge variant={emp.active ? 'success' : 'danger'}>
                        {emp.active ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-text-muted">Role &amp; Team</span>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <Badge variant="primary">{emp.role}</Badge>
                          <span className="text-text-secondary">{emp.team || '—'}</span>
                        </div>
                      </div>
                      <div>
                        <span className="text-text-muted">Files / Data CRUD</span>
                        <div className="mt-0.5">
                          <button
                            type="button"
                            onClick={() => void toggleCrudPermission(emp)}
                            className="cursor-pointer"
                          >
                            <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                              {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                            </Badge>
                          </button>
                        </div>
                      </div>
                      <div>
                        <span className="text-text-muted">Personal Mobile</span>
                        {isEditing ? (
                          <input
                            type="tel"
                            value={editForm.personalMobile}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, personalMobile: e.target.value }))
                            }
                            placeholder="+91..."
                            className="mt-0.5 w-full rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                          />
                        ) : (
                          <p className="mt-0.5 font-mono text-text">{emp.personalMobile || '—'}</p>
                        )}
                      </div>
                      <div>
                        <span className="text-text-muted">Softphone Number</span>
                        <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-text-secondary">
                          <Lock className="h-3 w-3 shrink-0" />
                          {emp.assignedCallingNumber || 'Unassigned'}
                        </p>
                      </div>
                      <div className="col-span-2">
                        <span className="text-text-muted">Address</span>
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.address}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, address: e.target.value }))
                            }
                            placeholder="Residential / Branch address"
                            className="mt-0.5 w-full rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                          />
                        ) : (
                          <p className="mt-0.5 text-text-secondary">{emp.address || '—'}</p>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-border pt-2.5">
                      {isEditing ? (
                        <>
                          <Button size="sm" variant="outline" onClick={() => void saveEdit(emp.id)}>
                            <Check className="h-3.5 w-3.5 text-success" /> Save
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                            <X className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="outline" onClick={() => startEdit(emp)}>
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                          {emp.id !== currentUser?.id && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Remove ${emp.name}`}
                              onClick={() => void removeEmployee(emp)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-danger-fg" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop & Tablet structured table with single shared column config */}
            <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead className="bg-bg-muted/70 text-[11px] uppercase tracking-wider text-text-muted">
                  <tr className="border-b border-border">
                    {EMPLOYEE_COLUMNS.map((col) => (
                      <th
                        key={col.key}
                        scope="col"
                        className={`whitespace-nowrap px-3 py-3 font-semibold ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        } ${col.minWidth || ''}`}
                        title={col.hint}
                      >
                        <span className="inline-flex items-center gap-1">
                          {col.label}
                          {col.locked && <Lock className="h-3 w-3 text-text-muted" />}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-bg-surface">
                  {filteredEmployees.map((emp) => {
                    const isEditing = editingId === emp.id;
                    return (
                      <tr key={emp.id} className="align-middle transition-colors hover:bg-bg-muted/40">
                        {/* 1. Employee */}
                        <td className="max-w-[220px] px-3 py-3">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editForm.name}
                              onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                              className="w-full rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                            />
                          ) : (
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-text" title={emp.name}>
                                {emp.name}
                              </p>
                              <p className="truncate text-[11px] text-text-muted" title={emp.email}>
                                {emp.email}
                              </p>
                            </div>
                          )}
                        </td>

                        {/* 2. Role & Team */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <Badge variant="primary">{emp.role}</Badge>
                          {isEditing ? (
                            <input
                              type="text"
                              value={editForm.team}
                              onChange={(e) => setEditForm((f) => ({ ...f, team: e.target.value }))}
                              placeholder="Team / Dept"
                              className="mt-1.5 block w-32 rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                            />
                          ) : (
                            <p className="mt-1 text-[11px] text-text-secondary">
                              {emp.team || '—'}
                            </p>
                          )}
                        </td>

                        {/* 3. Personal Mobile */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          {isEditing ? (
                            <input
                              type="tel"
                              value={editForm.personalMobile}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, personalMobile: e.target.value }))
                              }
                              placeholder="+91..."
                              className="w-36 rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                            />
                          ) : (
                            <span className="font-mono text-[11px] text-text">
                              {emp.personalMobile || '—'}
                            </span>
                          )}
                        </td>

                        {/* 4. Address */}
                        <td className="max-w-[200px] px-3 py-3">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editForm.address}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, address: e.target.value }))
                              }
                              placeholder="Residential / Branch address"
                              className="w-full rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                            />
                          ) : (
                            <span
                              className="inline-flex max-w-full items-center gap-1 text-[11px] text-text-secondary"
                              title={emp.address || 'Not provided'}
                            >
                              <MapPin className="h-3 w-3 shrink-0 text-text-muted" />
                              <span className="truncate">{emp.address || '—'}</span>
                            </span>
                          )}
                        </td>

                        {/* 5. Softphone Number */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg-muted/70 px-2.5 py-1 text-[11px] text-text-secondary"
                            title="Locked — Super Admin Managed"
                          >
                            <Lock className="h-3 w-3 shrink-0 text-text-muted" />
                            <Phone className="h-3 w-3 shrink-0 text-text-muted" />
                            <span className="font-mono">
                              {emp.assignedCallingNumber || 'Unassigned'}
                            </span>
                          </div>
                        </td>

                        {/* 6. Files / Data CRUD */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void toggleCrudPermission(emp)}
                            title="Click to toggle file upload & delete permission"
                            className="cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                              {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                            </Badge>
                          </button>
                        </td>

                        {/* 7. Status */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          {isEditing ? (
                            <button
                              type="button"
                              onClick={() => setEditForm((f) => ({ ...f, active: !f.active }))}
                            >
                              <Badge variant={editForm.active ? 'success' : 'danger'}>
                                {editForm.active ? 'Active' : 'Inactive'}
                              </Badge>
                            </button>
                          ) : (
                            <Badge variant={emp.active ? 'success' : 'danger'}>
                              {emp.active ? 'Active' : 'Inactive'}
                            </Badge>
                          )}
                        </td>

                        {/* 8. Actions */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                aria-label={`Save ${emp.name}`}
                                onClick={() => void saveEdit(emp.id)}
                              >
                                <Check className="h-3.5 w-3.5 text-success" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="Cancel edit"
                                onClick={() => setEditingId(null)}
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => startEdit(emp)}
                              >
                                <Pencil className="h-3.5 w-3.5" /> Edit
                              </Button>
                              {emp.id !== currentUser?.id && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Remove ${emp.name}`}
                                  onClick={() => void removeEmployee(emp)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-danger-fg" />
                                </Button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
