import { useCallback, useEffect, useState } from 'react';
import { Building2, Check, Lock, MapPin, Pencil, Phone, Plus, Trash2, UserCheck, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { Agency, SafeUser } from '@/types';

interface EmployeeRow extends SafeUser {
  assignedCallingNumber?: string | null;
}

export function MyEmployeesPage() {
  const currentUser = useAuthStore((s) => s.user);
  const addToast = useUIStore((s) => s.addToast);
  const isAgencyAdmin =
    currentUser?.role === 'Agency Admin' || currentUser?.role === 'Admin';

  const [agency, setAgency] = useState<Agency | null>(null);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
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

      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text">
            <UserCheck className="h-4 w-4 text-primary" />
            Agency Staff Directory ({employees.length})
          </h2>
        </div>

        {loading ? (
          <p className="text-xs text-text-muted">Loading employees...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Employee</th>
                  <th className="py-2.5 pr-3 font-medium">Role &amp; Team</th>
                  <th className="py-2.5 pr-3 font-medium">Personal Mobile (Editable)</th>
                  <th className="py-2.5 pr-3 font-medium">Address (Editable)</th>
                  <th className="py-2.5 pr-3 font-medium">
                    Softphone Calling Number (Locked — Super Admin Managed)
                  </th>
                  <th className="py-2.5 pr-3 font-medium">Files / Data CRUD</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {employees.map((emp) => {
                  const isEditing = editingId === emp.id;
                  return (
                    <tr key={emp.id} className="align-top">
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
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
                          }}
                        >
                          <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                            {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3 pr-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.name}
                            onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                            className="w-40 rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                          />
                        ) : (
                          <>
                            <p className="font-semibold text-text">{emp.name}</p>
                            <p className="text-[11px] text-text-muted">{emp.email}</p>
                          </>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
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
                          }}
                        >
                          <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                            {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3 pr-3">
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
                          <p className="mt-1 text-[11px] text-text-secondary">{emp.team}</p>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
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
                          }}
                        >
                          <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                            {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3 pr-3">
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
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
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
                          }}
                        >
                          <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                            {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3 pr-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.address}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, address: e.target.value }))
                            }
                            placeholder="Residential / Branch address"
                            className="w-48 rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                          />
                        ) : (
                          <span className="flex items-start gap-1 text-[11px] text-text-secondary">
                            <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-text-muted" />
                            <span>{emp.address || '—'}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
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
                          }}
                        >
                          <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                            {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg-muted/70 px-2.5 py-1 text-[11px] text-text-secondary">
                          <Lock className="h-3 w-3 text-text-muted" />
                          <Phone className="h-3 w-3 text-text-muted" />
                          <span className="font-mono">
                            {emp.assignedCallingNumber || 'Unassigned'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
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
                          }}
                        >
                          <Badge variant={emp.canUploadAndDelete !== false ? 'success' : 'neutral'}>
                            {emp.canUploadAndDelete !== false ? 'Allowed' : 'View Only'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3 pr-3">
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
                      <td className="py-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex gap-1">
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
                          <div className="inline-flex gap-1.5">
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
                                onClick={async () => {
                                  if (!window.confirm(`Remove employee "${emp.name}"?`)) return;
                                  await apiFetch(`/agency/employees/${emp.id}`, { method: 'DELETE' });
                                  addToast({ title: 'Employee removed', variant: 'success' });
                                  await load();
                                }}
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
        )}
      </Card>
    </div>
  );
}
