import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Lock, Pencil, Phone, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog, FloatingInput } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { Role, SafeUser } from '@/types';

const createUserSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  email: z.string().email('Valid email required'),
  role: z.enum(['Super Admin', 'Admin', 'Manager', 'Agent', 'FOS']),
  team: z.string().min(2, 'Team is required'),
  assignedMobileNumber: z.string().optional(),
});

type CreateUserForm = z.infer<typeof createUserSchema>;

const ROLE_PERMISSIONS: Record<Role, string[]> = {
  'Super Admin': [
    'Admin User CRUD',
    'Assign / Remove Mobile Numbers',
    'All System Settings',
    'All Call Logs & Recordings',
  ],
  Admin: [
    'Softphone Calling (Read-Only Number)',
    'Own Call Logs & Recordings',
    'CSV / XLSX / PDF Call Reports',
    'Accounts & Dashboard',
  ],
  Manager: ['Dashboard & Analysis', 'Bulk Allocation', 'Team Reports', 'Exports'],
  Agent: ['Assigned Accounts', 'Tasks', 'Own Call Logs', 'Payments View'],
  FOS: ['Field Work Map', 'Assigned Visits', 'Spot Receipt Entry'],
};

export function AdministrationPage() {
  const currentUser = useAuthStore((s) => s.user);
  const isSuperAdmin = currentUser?.role === 'Super Admin';
  const addToast = useUIStore((s) => s.addToast);

  const [users, setUsers] = useState<SafeUser[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<SafeUser | null>(null);
  const [simulatorOn, setSimulatorOn] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editMobileValue, setEditMobileValue] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserForm>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: '', email: '', role: 'Admin', team: 'Operations HQ', assignedMobileNumber: '' },
  });

  const load = async () => {
    try {
      const [res, sim] = await Promise.all([
        apiFetch<{ users: SafeUser[] }>('/admin/users'),
        apiFetch<{ enabled: boolean }>('/admin/simulator').catch(() => ({ enabled: false })),
      ]);
      setUsers(res.users);
      setSimulatorOn(sim.enabled);
    } catch (err) {
      addToast({
        title: 'Access restricted',
        description: err instanceof Error ? err.message : 'Admin or Manager role required',
        variant: 'warning',
      });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const onCreate = async (values: CreateUserForm) => {
    if (!isSuperAdmin) return;
    try {
      const res = await apiFetch<{ user: SafeUser }>('/admin/users', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setUsers((prev) => [...prev, res.user]);
      reset();
      addToast({ title: 'User created', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not create user',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const toggleActive = async (u: SafeUser) => {
    if (!isSuperAdmin) return;
    try {
      const res = await apiFetch<{ user: SafeUser }>(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active }),
      });
      setUsers((prev) => prev.map((item) => (item.id === u.id ? res.user : item)));
      addToast({ title: `${u.name} ${res.user.active ? 'enabled' : 'disabled'}`, variant: 'success' });
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Update failed', variant: 'error' });
    }
  };

  const saveAssignedMobile = async (u: SafeUser, nextNumber: string) => {
    if (!isSuperAdmin) return;
    try {
      const res = await apiFetch<{ user: SafeUser }>(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedMobileNumber: nextNumber.trim() }),
      });
      setUsers((prev) => prev.map((item) => (item.id === u.id ? res.user : item)));
      setEditingUserId(null);
      addToast({
        title: res.user.assignedMobileNumber
          ? `Assigned ${res.user.assignedMobileNumber} to ${u.name}`
          : `Removed assigned mobile number for ${u.name}`,
        variant: 'success',
      });
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Update failed', variant: 'error' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !isSuperAdmin) return;
    try {
      await apiFetch(`/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      addToast({ title: 'User removed', variant: 'success' });
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Delete failed', variant: 'error' });
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Administration & RBAC" breadcrumbs={['System', 'Administration']} />

      {!isSuperAdmin && (
        <Card className="flex items-center gap-3 border-warning/30 bg-warning-soft p-4 text-xs text-warning-fg">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            Read-only view: Only <strong>Super Admin</strong> can create, edit, or delete Admin accounts, assign mobile numbers, or change system settings. To update or change your assigned mobile number, please contact your Super Admin.
          </span>
        </Card>
      )}

      {isSuperAdmin && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-sm font-semibold text-text">Live Data Simulator (Dev / QA)</h2>
            <p className="text-xs text-text-muted">
              Generates realistic PTP, payment, callback, and FOS events every ~4.5s and broadcasts via Socket.IO.
            </p>
          </div>
          <Button
            variant={simulatorOn ? 'danger' : 'primary'}
            size="sm"
            onClick={async () => {
              const res = await apiFetch<{ enabled: boolean }>('/admin/simulator/toggle', {
                method: 'POST',
                body: JSON.stringify({ enabled: !simulatorOn }),
              });
              setSimulatorOn(res.enabled);
              addToast({
                title: res.enabled ? 'Live Simulator Started' : 'Live Simulator Stopped',
                variant: res.enabled ? 'success' : 'default',
              });
            }}
          >
            {simulatorOn ? 'Stop Simulator' : 'Start Simulator'}
          </Button>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {isSuperAdmin && (
          <Card className="p-5">
            <h2 className="mb-4 text-base font-semibold text-text">Create Admin / User</h2>
            <form onSubmit={handleSubmit(onCreate)} className="space-y-3" noValidate>
              <FloatingInput label="Full Name" error={errors.name?.message} {...register('name')} />
              <FloatingInput label="Email" type="email" error={errors.email?.message} {...register('email')} />
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Role</label>
                <select
                  {...register('role')}
                  className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                >
                  <option value="Admin">Admin</option>
                  <option value="Super Admin">Super Admin</option>
                  <option value="Manager">Manager</option>
                  <option value="Agent">Agent</option>
                  <option value="FOS">FOS</option>
                </select>
              </div>
              <FloatingInput label="Team / Zone" error={errors.team?.message} {...register('team')} />
              <FloatingInput
                label="Assigned Mobile Number (+91...)"
                error={errors.assignedMobileNumber?.message}
                {...register('assignedMobileNumber')}
              />
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                <Plus className="h-4 w-4" />
                Add User
              </Button>
            </form>
          </Card>
        )}

        <Card className={`p-5 ${isSuperAdmin ? 'xl:col-span-2' : 'xl:col-span-3'}`}>
          <h2 className="mb-4 text-base font-semibold text-text">Users ({users.length})</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3 font-medium">User</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Assigned Mobile</th>
                  <th className="py-2 pr-3 font-medium">Team</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  {isSuperAdmin && <th className="py-2 text-right font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => {
                  const isEditing = editingUserId === u.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-text">{u.name}</p>
                        <p className="text-[11px] text-text-muted">{u.email}</p>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={u.role === 'Super Admin' ? 'info' : 'primary'}>{u.role}</Badge>
                      </td>
                      <td className="py-3 pr-3">
                        {isEditing && isSuperAdmin ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="tel"
                              value={editMobileValue}
                              onChange={(e) => setEditMobileValue(e.target.value)}
                              placeholder="+91..."
                              className="w-32 rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              aria-label="Save assigned number"
                              onClick={() => void saveAssignedMobile(u, editMobileValue)}
                              className="rounded p-1 text-success hover:bg-success-soft"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel edit"
                              onClick={() => setEditingUserId(null)}
                              className="rounded p-1 text-text-muted hover:bg-bg-muted"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <Phone className="h-3 w-3 text-text-muted" />
                            <span className="font-mono text-[11px]">
                              {u.assignedMobileNumber || 'Unassigned'}
                            </span>
                            {isSuperAdmin && (
                              <button
                                type="button"
                                aria-label={`Edit mobile number for ${u.name}`}
                                onClick={() => {
                                  setEditingUserId(u.id);
                                  setEditMobileValue(u.assignedMobileNumber || '');
                                }}
                                className="rounded p-1 text-text-muted hover:bg-bg-muted hover:text-primary"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3">{u.team}</td>
                      <td className="py-3 pr-3">
                        {isSuperAdmin ? (
                          <button type="button" onClick={() => void toggleActive(u)}>
                            <Badge variant={u.active ? 'success' : 'danger'}>
                              {u.active ? 'Active' : 'Disabled'}
                            </Badge>
                          </button>
                        ) : (
                          <Badge variant={u.active ? 'success' : 'danger'}>
                            {u.active ? 'Active' : 'Disabled'}
                          </Badge>
                        )}
                      </td>
                      {isSuperAdmin && (
                        <td className="py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${u.name}`}
                            onClick={() => setDeleteTarget(u)}
                          >
                            <Trash2 className="h-4 w-4 text-danger" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-text">
          <ShieldCheck className="h-5 w-5 text-primary" />
          Role Permissions Matrix
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {(Object.keys(ROLE_PERMISSIONS) as Role[]).map((role) => (
            <div key={role} className="rounded-xl border border-border bg-bg p-4">
              <p className="font-semibold text-text">{role}</p>
              <ul className="mt-2 space-y-1 text-xs text-text-secondary">
                {ROLE_PERMISSIONS[role].map((perm) => (
                  <li key={perm}>• {perm}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete user?"
        description={`Remove ${deleteTarget?.name} (${deleteTarget?.email}) from Solvance?`}
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
