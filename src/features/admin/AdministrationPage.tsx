import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Building2,
  Check,
  Lock,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog, FloatingInput } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { Agency, AssignedNumber, Role, SafeUser } from '@/types';

const createAgencySchema = z.object({
  agencyName: z.string().min(2, 'Agency name is required'),
  registrationNumber: z.string().optional(),
  contactEmail: z.string().email('Valid email required'),
  contactPhone: z.string().min(8, 'Valid contact phone required'),
  maxSeats: z.coerce.number().int().min(1, 'At least 1 seat required'),
});

type CreateAgencyForm = z.infer<typeof createAgencySchema>;

const createUserSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  email: z.string().email('Valid email required'),
  role: z.enum(['Super Admin', 'Agency Admin', 'Employee', 'Admin', 'Manager', 'Agent', 'FOS']),
  agencyId: z.string().optional(),
  team: z.string().min(2, 'Team is required'),
  assignedMobileNumber: z.string().optional(),
});

type CreateUserForm = z.infer<typeof createUserSchema>;

const ROLE_PERMISSIONS: Record<Role, string[]> = {
  'Super Admin': [
    'Onboard & Suspend Agencies',
    'Create Agency Admin & Employees',
    'Assign / Reassign DID Numbers',
    'All-Agency Credit & Usage Monitoring',
  ],
  'Agency Admin': [
    'View Own Agency Employees',
    'View Agency Call Logs & Recordings',
    'Softphone Calling (Read-Only Number)',
    'Download Agency Reports',
  ],
  Employee: [
    'Softphone Calling (Read-Only Number)',
    'Own Call Logs & Recordings Only',
    'Download Own Call Recordings',
    'Assigned Accounts & Tasks',
  ],
  Admin: [
    'Softphone Calling (Read-Only Number)',
    'Agency Call Logs & Recordings',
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

  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string>('all');
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [assignedNumbers, setAssignedNumbers] = useState<AssignedNumber[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<SafeUser | null>(null);
  const [simulatorOn, setSimulatorOn] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editMobileValue, setEditMobileValue] = useState('');

  // New DID pool form state (Super Admin)
  const [newDidPhone, setNewDidPhone] = useState('');
  const [newDidAgencyId, setNewDidAgencyId] = useState('');
  const [newDidUserId, setNewDidUserId] = useState('');

  // Seat editing for agencies
  const [editingAgencyId, setEditingAgencyId] = useState<string | null>(null);
  const [editMaxSeats, setEditMaxSeats] = useState('1');

  const {
    register: registerAgency,
    handleSubmit: handleAgencySubmit,
    reset: resetAgency,
    formState: { errors: agencyErrors, isSubmitting: isSubmittingAgency },
  } = useForm<CreateAgencyForm>({
    resolver: zodResolver(createAgencySchema),
    defaultValues: {
      agencyName: '',
      registrationNumber: '',
      contactEmail: '',
      contactPhone: '',
      maxSeats: 5,
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserForm>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      name: '',
      email: '',
      role: 'Employee',
      agencyId: 'ag-1',
      team: 'Operations',
      assignedMobileNumber: '',
    },
  });

  const watchedRole = watch('role');

  const load = useCallback(async () => {
    try {
      const agencyQuery = selectedAgencyId !== 'all' ? `?agencyId=${encodeURIComponent(selectedAgencyId)}` : '';
      const [agRes, usrRes, numRes, sim] = await Promise.all([
        apiFetch<{ agencies: Agency[] }>('/admin/agencies'),
        apiFetch<{ users: SafeUser[] }>(`/admin/users${agencyQuery}`),
        apiFetch<{ assignedNumbers: AssignedNumber[] }>(`/admin/assigned-numbers${agencyQuery}`),
        apiFetch<{ enabled: boolean }>('/admin/simulator').catch(() => ({ enabled: false })),
      ]);
      setAgencies(agRes.agencies);
      setUsers(usrRes.users);
      setAssignedNumbers(numRes.assignedNumbers);
      setSimulatorOn(sim.enabled);
      if (agRes.agencies.length > 0 && !newDidAgencyId) {
        setNewDidAgencyId(agRes.agencies[0].id);
        setValue('agencyId', agRes.agencies[0].id);
      }
    } catch (err) {
      addToast({
        title: 'Access restricted',
        description: err instanceof Error ? err.message : 'Admin or Manager role required',
        variant: 'warning',
      });
    }
  }, [selectedAgencyId, newDidAgencyId, setValue, addToast]);

  useEffect(() => {
    if (isSuperAdmin) {
      void load();
    }
  }, [isSuperAdmin, load]);

  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Access Restricted" breadcrumbs={['System']} />
        <Card className="flex items-center gap-3 border-danger/30 bg-danger-soft p-5 text-sm text-danger-fg">
          <Lock className="h-5 w-5 shrink-0" />
          <span>
            403 Forbidden: Platform Administration is restricted to the Platform Super Admin.
          </span>
        </Card>
      </div>
    );
  }

  const onCreateAgency = async (values: CreateAgencyForm) => {
    if (!isSuperAdmin) return;
    try {
      const res = await apiFetch<{ agency: Agency }>('/admin/agencies', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setAgencies((prev) => [...prev, res.agency]);
      resetAgency();
      addToast({ title: `Agency "${res.agency.agencyName}" onboarded`, variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not create agency',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const toggleAgencyStatus = async (ag: Agency) => {
    if (!isSuperAdmin) return;
    const nextStatus = ag.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await apiFetch<{ agency: Agency }>(`/admin/agencies/${ag.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setAgencies((prev) => prev.map((a) => (a.id === ag.id ? res.agency : a)));
      addToast({ title: `${ag.agencyName} marked ${nextStatus}`, variant: 'success' });
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Update failed', variant: 'error' });
    }
  };

  const saveAgencySeats = async (ag: Agency) => {
    if (!isSuperAdmin) return;
    const parsedSeats = Number(editMaxSeats);
    if (!Number.isInteger(parsedSeats) || parsedSeats < 1) {
      addToast({ title: 'Seats must be at least 1', variant: 'error' });
      return;
    }
    try {
      const res = await apiFetch<{ agency: Agency }>(`/admin/agencies/${ag.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ maxSeats: parsedSeats }),
      });
      setAgencies((prev) => prev.map((a) => (a.id === ag.id ? res.agency : a)));
      setEditingAgencyId(null);
      addToast({ title: `Updated max seats to ${parsedSeats}`, variant: 'success' });
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Update failed', variant: 'error' });
    }
  };

  const onCreateUser = async (values: CreateUserForm) => {
    if (!isSuperAdmin) return;
    try {
      const payload = {
        ...values,
        agencyId: values.role === 'Super Admin' ? null : values.agencyId || agencies[0]?.id,
      };
      await apiFetch<{ user: SafeUser }>('/admin/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      reset({
        name: '',
        email: '',
        role: 'Employee',
        agencyId: values.agencyId || agencies[0]?.id || '',
        team: 'Operations',
        assignedMobileNumber: '',
      });
      addToast({ title: 'User account created', variant: 'success' });
      await load();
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
      await apiFetch<{ user: SafeUser }>(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedMobileNumber: nextNumber.trim() }),
      });
      setEditingUserId(null);
      addToast({
        title: nextNumber.trim()
          ? `Assigned ${nextNumber.trim()} to ${u.name}`
          : `Removed assigned mobile number for ${u.name}`,
        variant: 'success',
      });
      await load();
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Update failed', variant: 'error' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !isSuperAdmin) return;
    try {
      await apiFetch(`/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      addToast({ title: 'User removed', variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Delete failed', variant: 'error' });
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleAddAssignedNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    try {
      await apiFetch('/admin/assigned-numbers', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: newDidPhone,
          agencyId: newDidAgencyId,
          assignedUserId: newDidUserId || null,
        }),
      });
      setNewDidPhone('');
      setNewDidUserId('');
      addToast({ title: 'DID number added to agency pool', variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not add number', variant: 'error' });
    }
  };

  const handleReassignNumber = async (numId: string, nextUserId: string) => {
    if (!isSuperAdmin) return;
    try {
      await apiFetch(`/admin/assigned-numbers/${numId}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedUserId: nextUserId || null }),
      });
      addToast({ title: nextUserId ? 'Number assigned' : 'Number unassigned to agency pool', variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Reassignment failed', variant: 'error' });
    }
  };

  const agencyNameOf = (id: string | null) => {
    if (!id) return 'Platform HQ (Super Admin)';
    return agencies.find((a) => a.id === id)?.agencyName || id;
  };

  const userNameOf = (id: string | null) => {
    if (!id) return 'Unassigned (Pool)';
    return users.find((u) => u.id === id)?.name || id;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agency Hierarchy & Administration"
        breadcrumbs={['System', 'Administration']}
      />

      {!isSuperAdmin && (
        <Card className="flex items-center gap-3 border-warning/30 bg-warning-soft p-4 text-xs text-warning-fg">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            Tenant-scoped read-only view: Only <strong>Super Admin</strong> can onboard agencies, create employee sub-accounts, expand seats, or assign/modify DID mobile numbers. To add new employee numbers or update an assigned number, please contact your Super Admin.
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

      {/* Agencies Section */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {isSuperAdmin && (
          <Card className="p-5">
            <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-text">
              <Building2 className="h-4 w-4 text-primary" />
              Onboard Recovery Agency
            </h2>
            <form onSubmit={handleAgencySubmit(onCreateAgency)} className="space-y-3" noValidate>
              <FloatingInput
                label="Agency Name"
                error={agencyErrors.agencyName?.message}
                {...registerAgency('agencyName')}
              />
              <FloatingInput
                label="Registration No. (Optional)"
                error={agencyErrors.registrationNumber?.message}
                {...registerAgency('registrationNumber')}
              />
              <FloatingInput
                label="Contact Email"
                type="email"
                error={agencyErrors.contactEmail?.message}
                {...registerAgency('contactEmail')}
              />
              <FloatingInput
                label="Contact Phone (+91...)"
                error={agencyErrors.contactPhone?.message}
                {...registerAgency('contactPhone')}
              />
              <FloatingInput
                label="Purchased Max Seats"
                type="number"
                error={agencyErrors.maxSeats?.message}
                {...registerAgency('maxSeats')}
              />
              <Button type="submit" className="w-full" disabled={isSubmittingAgency}>
                <Plus className="h-4 w-4" />
                Create Agency
              </Button>
            </form>
          </Card>
        )}

        <Card className={`p-5 ${isSuperAdmin ? 'xl:col-span-2' : 'xl:col-span-3'}`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text">
              Authorized Recovery Agencies ({agencies.length})
            </h2>
            {isSuperAdmin && (
              <select
                value={selectedAgencyId}
                onChange={(e) => setSelectedAgencyId(e.target.value)}
                aria-label="Filter by agency"
                className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3 text-xs"
              >
                <option value="all">All Agencies & Platform</option>
                {agencies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.agencyName}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3 font-medium">Agency</th>
                  <th className="py-2 pr-3 font-medium">Contact</th>
                  <th className="py-2 pr-3 font-medium">Seats (Used / Max)</th>
                  <th className="py-2 pr-3 font-medium">DIDs</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {agencies.map((ag) => (
                  <tr key={ag.id}>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-text">{ag.agencyName}</p>
                      <p className="text-[11px] text-text-muted">
                        {ag.registrationNumber || ag.id}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <p>{ag.contactEmail}</p>
                      <p className="font-mono text-[11px] text-text-muted">{ag.contactPhone}</p>
                    </td>
                    <td className="py-3 pr-3">
                      {editingAgencyId === ag.id && isSuperAdmin ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            value={editMaxSeats}
                            onChange={(e) => setEditMaxSeats(e.target.value)}
                            className="w-16 rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void saveAgencySeats(ag)}
                            className="rounded p-1 text-success hover:bg-success-soft"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingAgencyId(null)}
                            className="rounded p-1 text-text-muted hover:bg-bg-muted"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">
                            {ag.usedSeats ?? 0} / {ag.maxSeats}
                          </span>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              aria-label={`Edit seats for ${ag.agencyName}`}
                              onClick={() => {
                                setEditingAgencyId(ag.id);
                                setEditMaxSeats(String(ag.maxSeats));
                              }}
                              className="rounded p-1 text-text-muted hover:bg-bg-muted hover:text-primary"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 font-medium">{ag.assignedNumbersCount ?? 0}</td>
                    <td className="py-3 pr-3">
                      {isSuperAdmin ? (
                        <button type="button" onClick={() => void toggleAgencyStatus(ag)}>
                          <Badge variant={ag.status === 'active' ? 'success' : 'danger'}>
                            {ag.status}
                          </Badge>
                        </button>
                      ) : (
                        <Badge variant={ag.status === 'active' ? 'success' : 'danger'}>
                          {ag.status}
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Users & Sub-Accounts Section */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {isSuperAdmin && (
          <Card className="p-5">
            <h2 className="mb-4 text-base font-semibold text-text">
              Create Agency Admin / Employee
            </h2>
            <form onSubmit={handleSubmit(onCreateUser)} className="space-y-3" noValidate>
              <FloatingInput label="Full Name" error={errors.name?.message} {...register('name')} />
              <FloatingInput label="Email" type="email" error={errors.email?.message} {...register('email')} />
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Role</label>
                <select
                  {...register('role')}
                  className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                >
                  <option value="Agency Admin">Agency Admin</option>
                  <option value="Employee">Employee</option>
                  <option value="Super Admin">Super Admin</option>
                  <option value="Manager">Manager</option>
                  <option value="FOS">FOS</option>
                </select>
              </div>
              {watchedRole !== 'Super Admin' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">
                    Assigned Agency
                  </label>
                  <select
                    {...register('agencyId')}
                    className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                  >
                    {agencies.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.agencyName} ({a.usedSeats ?? 0}/{a.maxSeats} seats)
                      </option>
                    ))}
                  </select>
                </div>
              )}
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
          <h2 className="mb-4 text-base font-semibold text-text">
            Users &amp; Sub-Accounts ({users.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3 font-medium">User</th>
                  <th className="py-2 pr-3 font-medium">Agency</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Assigned Mobile</th>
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
                      <td className="py-3 pr-3 text-[11px] text-text-secondary">
                        {agencyNameOf(u.agencyId)}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={u.role === 'Super Admin' ? 'info' : 'primary'}>
                          {u.role}
                        </Badge>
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

      {/* Assigned Numbers Pool */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text">
              Assigned DID Numbers Pool ({assignedNumbers.length})
            </h2>
            <p className="text-xs text-text-muted">
              1-to-1 enforced mapping between VOBIZ DIDs, Agencies, and individual Employees.
            </p>
          </div>
        </div>

        {isSuperAdmin && (
          <form
            onSubmit={handleAddAssignedNumber}
            className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-border bg-bg p-3 md:grid-cols-4"
          >
            <input
              type="tel"
              required
              value={newDidPhone}
              onChange={(e) => setNewDidPhone(e.target.value)}
              placeholder="DID Number (+91...)"
              className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
            <select
              value={newDidAgencyId}
              onChange={(e) => {
                setNewDidAgencyId(e.target.value);
                setNewDidUserId('');
              }}
              className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              {agencies.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.agencyName}
                </option>
              ))}
            </select>
            <select
              value={newDidUserId}
              onChange={(e) => setNewDidUserId(e.target.value)}
              className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="">Leave Unassigned (Agency Pool)</option>
              {users
                .filter((u) => u.agencyId === newDidAgencyId)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
            </select>
            <Button type="submit" size="sm">
              <Plus className="h-4 w-4" /> Add DID Number
            </Button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3 font-medium">DID Number</th>
                <th className="py-2 pr-3 font-medium">Agency</th>
                <th className="py-2 pr-3 font-medium">Assigned Employee (1-to-1)</th>
                <th className="py-2 pr-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {assignedNumbers.map((num) => (
                <tr key={num.id}>
                  <td className="py-3 pr-3 font-mono font-semibold text-text">{num.phoneNumber}</td>
                  <td className="py-3 pr-3 text-text-secondary">{agencyNameOf(num.agencyId)}</td>
                  <td className="py-3 pr-3">
                    {isSuperAdmin ? (
                      <select
                        value={num.assignedUserId || ''}
                        onChange={(e) => void handleReassignNumber(num.id, e.target.value)}
                        aria-label={`Assign ${num.phoneNumber}`}
                        className="min-h-[32px] rounded-lg border border-border bg-bg-surface px-2 text-xs"
                      >
                        <option value="">Unassigned (Agency Pool)</option>
                        {users
                          .filter((u) => u.agencyId === num.agencyId)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.role})
                            </option>
                          ))}
                      </select>
                    ) : (
                      <span>{userNameOf(num.assignedUserId)}</span>
                    )}
                  </td>
                  <td className="py-3 pr-3">
                    <Badge
                      variant={
                        num.status === 'active'
                          ? 'success'
                          : num.status === 'unassigned'
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {num.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-text">
          <ShieldCheck className="h-5 w-5 text-primary" />
          Role Permissions Matrix
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(['Super Admin', 'Agency Admin', 'Employee', 'Manager'] as Role[]).map((role) => (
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
