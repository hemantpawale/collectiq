import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  Building2,
  Crown,
  Download,
  Eye,
  History,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { BulkEmployeeDraft, BulkEmployeeGrid } from './BulkEmployeeGrid';
import { DataAccessSection } from './DataAccessSection';
import { AgencyVoiceCallingTab } from './AgencyVoiceCallingTab';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog, EmptyState } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { exportToCsv } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import {
  Agency,
  BillingCycle,
  CredentialAuditLog,
  PaymentStatus,
  Role,
  SafeUser,
  SubscriptionPlan,
  SubscriptionStatus,
} from '@/types';

const PASSWORD_POLICY_HINT =
  'Min 8 chars, including uppercase, lowercase, number, and special character.';

function validatePasswordClient(pwd: string): string | null {
  if (pwd.length < 8) return 'Password must be at least 8 characters';
  if (!/[A-Z]/.test(pwd)) return 'Include at least one uppercase letter';
  if (!/[a-z]/.test(pwd)) return 'Include at least one lowercase letter';
  if (!/[0-9]/.test(pwd)) return 'Include at least one number';
  if (!/[^A-Za-z0-9]/.test(pwd)) return 'Include at least one special character';
  return null;
}

const ACTION_LABEL: Record<CredentialAuditLog['actionType'], string> = {
  admin_created: 'Account Created',
  email_updated: 'Email Updated',
  password_reset: 'Password Reset',
  email_and_password_updated: 'Email & Password Updated',
};

export function AdministrationPage() {
  const currentUser = useAuthStore((s) => s.user);
  const isSuperAdmin = currentUser?.role === 'Super Admin';
  const addToast = useUIStore((s) => s.addToast);

  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [adminSection, setAdminSection] = useState<'agencies' | 'data-access'>('agencies');
  const [loadingAgencies, setLoadingAgencies] = useState(true);
  const [agenciesError, setAgenciesError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [vobizNumbers, setVobizNumbers] = useState<
    Array<{
      number: string;
      alias?: string;
      region?: string;
      assignedAgencyId: string | null;
      assignedUserId: string | null;
    }>
  >([]);
  const [refreshingVobiz, setRefreshingVobiz] = useState(false);

  const refreshVobizNumbers = useCallback(async (showToast = false) => {
    setRefreshingVobiz(true);
    try {
      const vobRes = await apiFetch<{
        numbers: Array<{
          number: string;
          alias?: string;
          region?: string;
          assignedAgencyId: string | null;
          assignedUserId: string | null;
        }>;
      }>('/telephony/vobiz-numbers');
      setVobizNumbers(vobRes.numbers);
      if (showToast) {
        addToast({
          title: `Synced ${vobRes.numbers.length} VOBIZ number(s)`,
          variant: 'success',
        });
      }
    } catch {
      if (showToast) {
        addToast({ title: 'Failed to sync VOBIZ numbers', variant: 'error' });
      }
    } finally {
      setRefreshingVobiz(false);
    }
  }, [addToast]);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'subscription' | 'employees' | 'voice-calling' | 'audit'>('employees');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'seats'>('newest');
  const [showStats, setShowStats] = useState(false);

  const [showSubModal, setShowSubModal] = useState(false);
  const [subForm, setSubForm] = useState({
    planId: '',
    billingCycle: 'monthly' as BillingCycle,
    customPrice: '',
    customMaxSeats: '',
    endDate: '',
    paymentStatus: 'paid' as PaymentStatus,
    subscriptionStatus: 'active' as SubscriptionStatus,
  });

  const [agencyUsers, setAgencyUsers] = useState<SafeUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<CredentialAuditLog[]>([]);
  const [employeeSearch, setEmployeeSearch] = useState('');

  // Modals
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [editAgencyTarget, setEditAgencyTarget] = useState<Agency | null>(null);
  const [deleteAgencyTarget, setDeleteAgencyTarget] = useState<Agency | null>(null);

  const [credModalUser, setCredModalUser] = useState<SafeUser | null>(null);
  const [showAddEmpModal, setShowAddEmpModal] = useState(false);
  const [showBulkAddEmpModal, setShowBulkAddEmpModal] = useState(false);
  const [onboardEmployees, setOnboardEmployees] = useState<BulkEmployeeDraft[]>([]);
  const [bulkAddRows, setBulkAddRows] = useState<BulkEmployeeDraft[]>([]);
  const [editEmpTarget, setEditEmpTarget] = useState<SafeUser | null>(null);
  const [deleteEmpTarget, setDeleteEmpTarget] = useState<SafeUser | null>(null);

  // Forms
  const [onboardForm, setOnboardForm] = useState({
    agencyName: '',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
    assignedDid: '',
    planId: 'plan-starter',
    billingCycle: 'monthly' as BillingCycle,
    customPrice: '',
  });

  const [editAgencyForm, setEditAgencyForm] = useState({
    agencyName: '',
    registrationNumber: '',
    contactEmail: '',
    contactPhone: '',
    maxSeats: 1,
    status: 'active' as 'active' | 'suspended',
    assignedDid: '',
    cascadeToEmployees: true,
  });

  const [credForm, setCredForm] = useState({ email: '', password: '' });

  const [addEmpForm, setAddEmpForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'Employee' as Role,
    team: 'Operations',
    assignedMobileNumber: '',
  });

  const [editEmpForm, setEditEmpForm] = useState({
    name: '',
    role: 'Employee' as Role,
    team: '',
    active: true,
    assignedMobileNumber: '',
    newPassword: '',
  });

  const loadAgencies = useCallback(async () => {
    setLoadingAgencies(true);
    setAgenciesError(null);
    try {
      const [agRes, plRes, vobRes, healthRes] = await Promise.all([
        apiFetch<{ agencies: Agency[] }>('/admin/agencies'),
        apiFetch<{ plans: SubscriptionPlan[] }>('/superadmin/subscription-plans').catch(() => ({
          plans: [] as SubscriptionPlan[],
        })),
        apiFetch<{
          numbers: Array<{
            number: string;
            assignedAgencyId: string | null;
            assignedUserId: string | null;
          }>;
        }>('/telephony/vobiz-numbers').catch(() => ({
          numbers: [] as Array<{
            number: string;
            assignedAgencyId: string | null;
            assignedUserId: string | null;
          }>,
        })),
        apiFetch<{ storage?: string; warning?: string }>('/health').catch(() => ({
          storage: undefined,
          warning: undefined,
        })),
      ]);
      setAgencies(agRes.agencies);
      setPlans(plRes.plans);
      setVobizNumbers(vobRes.numbers);
      setStorageWarning(healthRes.warning || null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach server';
      setAgenciesError(msg);
      addToast({
        title: 'Failed to load agencies',
        description: msg,
        variant: 'error',
      });
    } finally {
      setLoadingAgencies(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (showOnboardModal || editAgencyTarget) {
      void refreshVobizNumbers();
    }
  }, [showOnboardModal, editAgencyTarget, refreshVobizNumbers]);

  const loadAgencyDetail = useCallback(
    async (agencyId: string) => {
      try {
        const [uRes, aRes] = await Promise.all([
          apiFetch<{ users: SafeUser[] }>(`/admin/users?agencyId=${encodeURIComponent(agencyId)}`),
          apiFetch<{ logs: CredentialAuditLog[] }>(
            `/superadmin/agencies/${encodeURIComponent(agencyId)}/credential-audit-logs`,
          ),
        ]);
        setAgencyUsers(uRes.users);
        setAuditLogs(aRes.logs);
      } catch (err) {
        addToast({
          title: 'Failed to load agency details',
          description: err instanceof Error ? err.message : 'Error',
          variant: 'error',
        });
      }
    },
    [addToast],
  );

  useEffect(() => {
    if (isSuperAdmin) {
      void loadAgencies();
    }
  }, [isSuperAdmin, loadAgencies]);

  useEffect(() => {
    if (isSuperAdmin && selectedAgencyId) {
      void loadAgencyDetail(selectedAgencyId);
    }
  }, [isSuperAdmin, selectedAgencyId, loadAgencyDetail]);

  const selectedAgency = useMemo(
    () => agencies.find((a) => a.id === selectedAgencyId) || null,
    [agencies, selectedAgencyId],
  );

  const visibleAgencies = useMemo(() => {
    const filtered = agencies.filter((a) => statusFilter === 'all' || a.status === statusFilter);
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.agencyName.localeCompare(b.agencyName);
      if (sortBy === 'seats') return (b.usedSeats ?? 0) - (a.usedSeats ?? 0);
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [agencies, statusFilter, sortBy]);

  const adminStats = useMemo(() => {
    const totalEmployees = agencies.reduce((s, a) => s + (a.usedSeats ?? 0), 0);
    const totalCalls = agencies.reduce((s, a) => s + (a.totalCalls ?? 0), 0);
    const totalCredits = agencies.reduce((s, a) => s + (a.totalCreditsUsed ?? 0), 0);
    const activeSubs = agencies.filter((a) => a.subscription?.subscriptionStatus === 'active').length;
    return { totalEmployees, totalCalls, totalCredits, activeSubs };
  }, [agencies]);

  const primaryAdminUser = useMemo(() => {
    return (
      agencyUsers.find((u) => u.role === 'Agency Admin' || u.role === 'Admin') || null
    );
  }, [agencyUsers]);

  const agencyStaff = useMemo(() => {
    return agencyUsers.filter(
      (u) =>
        u.agencyId === selectedAgency?.id &&
        u.role !== 'Super Admin' &&
        u.id !== primaryAdminUser?.id,
    );
  }, [agencyUsers, selectedAgency?.id, primaryAdminUser?.id]);

  const filteredEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return agencyStaff;
    return agencyStaff.filter((u) =>
      `${u.id} ${u.name} ${u.email} ${u.role} ${u.assignedMobileNumber || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [agencyStaff, employeeSearch]);

  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Access Restricted" breadcrumbs={['System']} />
        <Card className="flex items-center gap-3 border-danger/30 bg-danger-soft p-5 text-sm text-danger-fg">
          <Lock className="h-5 w-5 shrink-0" />
          <span>403 Forbidden: Platform Administration is restricted to the Platform Super Admin.</span>
        </Card>
      </div>
    );
  }

  const handleOnboardAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onboardForm.adminPassword) {
      const err = validatePasswordClient(onboardForm.adminPassword);
      if (err) {
        addToast({ title: 'Weak Admin Password', description: err, variant: 'error' });
        return;
      }
    }
    for (let i = 0; i < onboardEmployees.length; i += 1) {
      const emp = onboardEmployees[i];
      const err = validatePasswordClient(emp.password);
      if (err) {
        addToast({
          title: `Employee #${i + 1} Password Error`,
          description: `${emp.email || emp.employeeCode}: ${err}`,
          variant: 'error',
        });
        return;
      }
    }
    try {
      const res = await apiFetch<{ createdEmployeesCount?: number }>('/superadmin/agencies/onboard-full', {
        method: 'POST',
        body: JSON.stringify({
          agencyName: onboardForm.agencyName,
          adminName: onboardForm.adminName,
          adminEmail: onboardForm.adminEmail,
          adminPassword: onboardForm.adminPassword,
          assignedDid: onboardForm.assignedDid || undefined,
          planId: onboardForm.planId || undefined,
          billingCycle: onboardForm.billingCycle,
          customPrice: onboardForm.customPrice ? Number(onboardForm.customPrice) : undefined,
          employees: onboardEmployees.map((emp) => ({
            employeeCode: emp.employeeCode,
            name: emp.name,
            email: emp.email,
            password: emp.password,
            role: emp.role,
          })),
        }),
      });
      setShowOnboardModal(false);
      setOnboardEmployees([]);
      setOnboardForm({
        agencyName: '',
        adminName: '',
        adminEmail: '',
        adminPassword: '',
        assignedDid: '',
        planId: 'plan-starter',
        billingCycle: 'monthly',
        customPrice: '',
      });
      addToast({
        title: 'Recovery Agency onboarded',
        description: res.createdEmployeesCount
          ? `Created agency, Primary Admin, and ${res.createdEmployeesCount} employee(s).`
          : undefined,
        variant: 'success',
      });
      await loadAgencies();
    } catch (err) {
      addToast({
        title: 'Onboarding failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleBulkAddEmployees = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgencyId || bulkAddRows.length === 0) return;
    for (let i = 0; i < bulkAddRows.length; i += 1) {
      const emp = bulkAddRows[i];
      const err = validatePasswordClient(emp.password);
      if (err) {
        addToast({
          title: `Employee #${i + 1} Password Error`,
          description: `${emp.email || emp.employeeCode}: ${err}`,
          variant: 'error',
        });
        return;
      }
    }
    try {
      const res = await apiFetch<{ createdCount: number }>(
        `/superadmin/agencies/${selectedAgencyId}/employees/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({
            employees: bulkAddRows.map((emp) => ({
              employeeCode: emp.employeeCode,
              name: emp.name,
              email: emp.email,
              password: emp.password,
              role: emp.role,
            })),
          }),
        },
      );
      setShowBulkAddEmpModal(false);
      setBulkAddRows([]);
      addToast({
        title: `${res.createdCount} employee(s) added`,
        variant: 'success',
      });
      await Promise.all([loadAgencies(), loadAgencyDetail(selectedAgencyId)]);
    } catch (err) {
      addToast({
        title: 'Bulk import failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgency) return;
    try {
      await apiFetch(`/superadmin/agencies/${selectedAgency.id}/subscription`, {
        method: 'PUT',
        body: JSON.stringify({
          planId: subForm.planId,
          billingCycle: subForm.billingCycle,
          customPrice: subForm.customPrice ? Number(subForm.customPrice) : undefined,
          customMaxSeats: subForm.customMaxSeats ? Number(subForm.customMaxSeats) : undefined,
          endDate: subForm.endDate || undefined,
          paymentStatus: subForm.paymentStatus,
          subscriptionStatus: subForm.subscriptionStatus,
        }),
      });
      setShowSubModal(false);
      addToast({ title: 'Agency subscription updated', variant: 'success' });
      await loadAgencies();
    } catch (err) {
      addToast({
        title: 'Subscription update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleUpdateAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAgencyTarget) return;
    try {
      await apiFetch(`/admin/agencies/${editAgencyTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editAgencyForm,
          maxSeats: Number(editAgencyForm.maxSeats) || 1,
        }),
      });
      setEditAgencyTarget(null);
      addToast({ title: 'Agency updated', variant: 'success' });
      await Promise.all([
        loadAgencies(),
        ...(selectedAgencyId ? [loadAgencyDetail(selectedAgencyId)] : []),
      ]);
    } catch (err) {
      addToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleDeleteAgency = async () => {
    if (!deleteAgencyTarget) return;
    try {
      await apiFetch(`/admin/agencies/${deleteAgencyTarget.id}`, { method: 'DELETE' });
      if (selectedAgencyId === deleteAgencyTarget.id) setSelectedAgencyId(null);
      setDeleteAgencyTarget(null);
      addToast({ title: 'Agency deleted', variant: 'success' });
      await loadAgencies();
    } catch (err) {
      addToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credModalUser) return;
    if (credForm.password) {
      const err = validatePasswordClient(credForm.password);
      if (err) {
        addToast({ title: 'Password Policy Error', description: err, variant: 'error' });
        return;
      }
    }
    try {
      await apiFetch(`/superadmin/users/${credModalUser.id}/credentials`, {
        method: 'PATCH',
        body: JSON.stringify({
          email: credForm.email.trim() || undefined,
          password: credForm.password || undefined,
        }),
      });
      setCredModalUser(null);
      setCredForm({ email: '', password: '' });
      addToast({
        title: 'Credentials updated & active sessions invalidated',
        variant: 'success',
      });
      await loadAgencies();
      if (selectedAgencyId) await loadAgencyDetail(selectedAgencyId);
    } catch (err) {
      addToast({
        title: 'Credential update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgencyId) return;
    if (addEmpForm.password) {
      const err = validatePasswordClient(addEmpForm.password);
      if (err) {
        addToast({ title: 'Password Policy Error', description: err, variant: 'error' });
        return;
      }
    }
    try {
      await apiFetch('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          ...addEmpForm,
          agencyId: selectedAgencyId,
        }),
      });
      setShowAddEmpModal(false);
      setAddEmpForm({
        name: '',
        email: '',
        password: '',
        role: 'Employee',
        team: 'Operations',
        assignedMobileNumber: '',
      });
      addToast({ title: 'Employee sub-account created', variant: 'success' });
      await Promise.all([loadAgencies(), loadAgencyDetail(selectedAgencyId)]);
    } catch (err) {
      addToast({
        title: 'Could not add employee',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleEditEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEmpTarget || !selectedAgencyId) return;
    try {
      if (editEmpForm.newPassword) {
        const err = validatePasswordClient(editEmpForm.newPassword);
        if (err) {
          addToast({ title: 'Password Policy Error', description: err, variant: 'error' });
          return;
        }
        await apiFetch(`/superadmin/users/${editEmpTarget.id}/credentials`, {
          method: 'PATCH',
          body: JSON.stringify({ password: editEmpForm.newPassword }),
        });
      }
      await apiFetch(`/admin/users/${editEmpTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editEmpForm.name,
          role: editEmpForm.role,
          team: editEmpForm.team,
          active: editEmpForm.active,
          assignedMobileNumber: editEmpForm.assignedMobileNumber,
        }),
      });
      setEditEmpTarget(null);
      addToast({ title: 'Employee updated', variant: 'success' });
      await Promise.all([loadAgencies(), loadAgencyDetail(selectedAgencyId)]);
    } catch (err) {
      addToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleDeleteEmployee = async () => {
    if (!deleteEmpTarget || !selectedAgencyId) return;
    try {
      await apiFetch(`/admin/users/${deleteEmpTarget.id}`, { method: 'DELETE' });
      setDeleteEmpTarget(null);
      addToast({ title: 'Employee removed & DID released to pool', variant: 'success' });
      await Promise.all([loadAgencies(), loadAgencyDetail(selectedAgencyId)]);
    } catch (err) {
      addToast({
        title: 'Remove failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title={selectedAgency ? selectedAgency.agencyName : 'Authorized Recovery Agencies'}
          breadcrumbs={
            selectedAgency
              ? ['System', 'Agencies', selectedAgency.agencyName]
              : ['System', 'Agency Administration']
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          {!selectedAgency && (
            <>
              <Button
                variant={adminSection === 'agencies' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setAdminSection('agencies')}
              >
                <Building2 className="h-4 w-4" /> Agencies
              </Button>
              <Button
                variant={adminSection === 'data-access' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setAdminSection('data-access')}
              >
                <KeyRound className="h-4 w-4" /> Data Access
              </Button>
              <Button onClick={() => setShowOnboardModal(true)}>
                <Plus className="h-4 w-4" /> Onboard New Agency
              </Button>
            </>
          )}
          {selectedAgency && (
            <Button
              variant="outline"
              onClick={() => {
                setSelectedAgencyId(null);
                setEmployeeSearch('');
              }}
            >
              <ArrowLeft className="h-4 w-4" /> Back to Agencies
            </Button>
          )}
        </div>
      </div>

      {!selectedAgency && adminSection === 'data-access' && (
        <DataAccessSection
          agencies={agencies.map((a) => ({ id: a.id, agencyName: a.agencyName }))}
          onSeeded={() => void loadAgencies()}
        />
      )}

      {/* ── MASTER VIEW: AUTHORIZED RECOVERY AGENCIES TABLE ── */}
      {!selectedAgency && adminSection === 'agencies' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
                aria-label="Filter agencies by status"
                className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3 text-xs"
              >
                <option value="all">Filter: All Statuses</option>
                <option value="active">Active Only</option>
                <option value="suspended">Suspended Only</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'name' | 'seats')}
                aria-label="Sort agencies"
                className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3 text-xs"
              >
                <option value="newest">Sort: Newest</option>
                <option value="name">Sort: Agency Name</option>
                <option value="seats">Sort: Most Seats</option>
              </select>
              <Button
                size="sm"
                variant={showStats ? 'primary' : 'outline'}
                onClick={() => setShowStats((v) => !v)}
              >
                <BarChart2 className="h-3.5 w-3.5" /> Show Statistics
              </Button>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={visibleAgencies.length === 0}
              onClick={() => {
                const rows = visibleAgencies.map((a) => ({
                  AgencyID: a.id,
                  AgencyName: a.agencyName,
                  PrimaryAdmin: a.primaryAdmin?.email || 'None',
                  Plan: a.subscription?.planName || 'None',
                  ContactPhone: a.contactPhone,
                  UsedSeats: a.usedSeats ?? 0,
                  MaxSeats: a.maxSeats,
                  AssignedDIDs: a.assignedNumbersCount ?? 0,
                  Status: a.status,
                }));
                exportToCsv(rows, 'solvance-agencies');
                addToast({ title: 'Agencies exported to CSV', variant: 'success' });
              }}
            >
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
          </div>

          {showStats && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Card className="p-4">
                <p className="text-xs font-medium text-text-muted">Total Agencies</p>
                <p className="mt-1 text-2xl font-bold text-text">{agencies.length}</p>
              </Card>
              <Card className="p-4">
                <p className="text-xs font-medium text-text-muted">Total Employees</p>
                <p className="mt-1 text-2xl font-bold text-text">{adminStats.totalEmployees}</p>
              </Card>
              <Card className="p-4">
                <p className="text-xs font-medium text-text-muted">Total Calls &amp; Credits Used</p>
                <p className="mt-1 text-2xl font-bold text-text">
                  {adminStats.totalCalls} • ₹{adminStats.totalCredits.toFixed(2)}
                </p>
              </Card>
              <Card className="p-4">
                <p className="text-xs font-medium text-text-muted">Active Subscriptions</p>
                <p className="mt-1 text-2xl font-bold text-primary">{adminStats.activeSubs}</p>
              </Card>
            </div>
          )}

          {storageWarning && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
              <p className="font-semibold">Production Persistence Warning</p>
              <p className="mt-0.5">{storageWarning}</p>
            </div>
          )}

          <Card className="p-5">
            {loadingAgencies ? (
              <div className="space-y-3 py-6">
                <div className="h-8 w-full animate-pulse rounded-lg bg-bg-muted" />
                <div className="h-8 w-full animate-pulse rounded-lg bg-bg-muted" />
                <div className="h-8 w-2/3 animate-pulse rounded-lg bg-bg-muted" />
              </div>
            ) : agenciesError ? (
              <EmptyState
                title="Unable to Load Agencies"
                description={`Server connection issue (${agenciesError}). Your saved records are safe — click Retry to reload.`}
                action={
                  <Button onClick={() => void loadAgencies()}>
                    <RefreshCw className="h-4 w-4" /> Retry
                  </Button>
                }
              />
            ) : visibleAgencies.length === 0 ? (
              <EmptyState
                title="0 Agencies"
                description="No agencies onboarded yet. Click '+ Onboard New Agency' to add your first agency."
                action={
                  <Button onClick={() => setShowOnboardModal(true)}>
                    <Plus className="h-4 w-4" /> Onboard New Agency
                  </Button>
                }
              />
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2.5 pr-3 font-medium">Agency ID</th>
                    <th className="py-2.5 pr-3 font-medium">Agency Name &amp; Reg No.</th>
                    <th className="py-2.5 pr-3 font-medium">Primary Agency Admin</th>
                    <th className="py-2.5 pr-3 font-medium">Subscription Plan</th>
                    <th className="py-2.5 pr-3 font-medium">Contact Phone</th>
                    <th className="py-2.5 pr-3 font-medium">Seats (Used / Max)</th>
                    <th className="py-2.5 pr-3 font-medium">Assigned DIDs</th>
                    <th className="py-2.5 pr-3 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleAgencies.map((ag) => (
                  <tr key={ag.id} className="hover:bg-bg-muted/40">
                    <td className="py-3 pr-3 font-mono">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAgencyId(ag.id);
                          setDetailTab('employees');
                        }}
                        className="font-semibold text-primary hover:underline"
                      >
                        {ag.id}
                      </button>
                    </td>
                    <td className="py-3 pr-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAgencyId(ag.id);
                          setDetailTab('employees');
                        }}
                        className="text-left"
                      >
                        <p className="font-semibold text-primary hover:underline">{ag.agencyName}</p>
                        <p className="text-[11px] text-text-muted">
                          {ag.registrationNumber || 'No registration no.'}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 pr-3">
                      {ag.primaryAdmin ? (
                        <div>
                          <p className="font-medium text-text">{ag.primaryAdmin.name}</p>
                          <p className="text-[11px] text-text-muted">{ag.primaryAdmin.email}</p>
                        </div>
                      ) : (
                        <span className="text-text-muted">Not configured</span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      {ag.subscription ? (
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-text">{ag.subscription.planName}</span>
                            <Badge
                              variant={
                                ag.subscription.paymentStatus === 'paid' ? 'success' : 'warning'
                              }
                            >
                              {ag.subscription.paymentStatus}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-text-muted">
                            Renews {ag.subscription.endDate}
                          </p>
                        </div>
                      ) : (
                        <span className="text-text-muted">No plan</span>
                      )}
                    </td>
                    <td className="py-3 pr-3 font-mono text-[11px]">{ag.contactPhone}</td>
                    <td className="py-3 pr-3 font-semibold">
                      {ag.usedSeats ?? 0} / {ag.maxSeats}
                    </td>
                    <td className="py-3 pr-3 font-medium">{ag.assignedNumbersCount ?? 0}</td>
                    <td className="py-3 pr-3">
                      <Badge variant={ag.status === 'active' ? 'success' : 'danger'}>
                        {ag.status}
                      </Badge>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedAgencyId(ag.id);
                            setDetailTab('employees');
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Edit ${ag.agencyName}`}
                          onClick={() => {
                            setEditAgencyTarget(ag);
                            setEditAgencyForm({
                              agencyName: ag.agencyName,
                              registrationNumber: ag.registrationNumber || '',
                              contactEmail: ag.contactEmail,
                              contactPhone: ag.contactPhone,
                              maxSeats: ag.maxSeats,
                              status: ag.status,
                              assignedDid: ag.defaultDid || ag.primaryAdmin?.assignedDid || '',
                              cascadeToEmployees: true,
                            });
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${ag.agencyName}`}
                          onClick={() => setDeleteAgencyTarget(ag)}
                        >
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
        </div>
      )}

      {/* ── DETAIL VIEW: SELECTED AGENCY ── */}
      {selectedAgency && (
        <div className="space-y-6">
          {/* Section A: Agency & Primary Admin Login Credentials Card */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-text">
                  <Building2 className="h-4 w-4 text-primary" />
                  Agency Profile
                </h2>
                <div className="flex items-center gap-1.5">
                  <Badge variant={selectedAgency.status === 'active' ? 'success' : 'danger'}>
                    {selectedAgency.status}
                  </Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit ${selectedAgency.agencyName}`}
                    title="Edit Agency"
                    onClick={() => {
                      setEditAgencyTarget(selectedAgency);
                      setEditAgencyForm({
                        agencyName: selectedAgency.agencyName,
                        registrationNumber: selectedAgency.registrationNumber || '',
                        contactEmail: selectedAgency.contactEmail,
                        contactPhone: selectedAgency.contactPhone,
                        maxSeats: selectedAgency.maxSeats,
                        status: selectedAgency.status,
                        assignedDid: selectedAgency.defaultDid || selectedAgency.primaryAdmin?.assignedDid || '',
                        cascadeToEmployees: true,
                      });
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${selectedAgency.agencyName}`}
                    title="Delete Agency"
                    onClick={() => setDeleteAgencyTarget(selectedAgency)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-danger" />
                  </Button>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-text-muted">Agency ID</dt>
                  <dd className="font-mono font-semibold text-text">{selectedAgency.id}</dd>
                </div>
                <div>
                  <dt className="text-text-muted">Registration No.</dt>
                  <dd className="font-medium text-text">
                    {selectedAgency.registrationNumber || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-text-muted">Contact Email</dt>
                  <dd className="font-medium text-text">{selectedAgency.contactEmail}</dd>
                </div>
                <div>
                  <dt className="text-text-muted">Contact Phone</dt>
                  <dd className="font-mono font-medium text-text">{selectedAgency.contactPhone}</dd>
                </div>
                <div>
                  <dt className="text-text-muted">Seats (Used / Max)</dt>
                  <dd className="font-semibold text-text">
                    {selectedAgency.usedSeats ?? 0} / {selectedAgency.maxSeats}
                  </dd>
                </div>
                <div>
                  <dt className="text-text-muted">Assigned DIDs</dt>
                  <dd className="font-semibold text-text">
                    {selectedAgency.assignedNumbersCount ?? 0}
                  </dd>
                </div>
              </dl>
            </Card>

            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-text">
                  <KeyRound className="h-4 w-4 text-primary" />
                  Primary Agency Admin Credentials
                </h2>
                {primaryAdminUser && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCredModalUser(primaryAdminUser);
                      setCredForm({ email: primaryAdminUser.email, password: '' });
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit Credentials / Reset Password
                  </Button>
                )}
              </div>
              {primaryAdminUser ? (
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-text-muted">Admin Name</dt>
                    <dd className="font-semibold text-text">{primaryAdminUser.name}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">User ID</dt>
                    <dd className="font-mono text-text">{primaryAdminUser.id}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Login Email / Username</dt>
                    <dd className="font-medium text-primary">{primaryAdminUser.email}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Password</dt>
                    <dd className="font-mono text-text-muted">••••••••••••</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-text-muted">
                  No Primary Agency Admin assigned yet. Add an Agency Admin under the Employees tab.
                </p>
              )}
            </Card>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
            <Button
              size="sm"
              variant={detailTab === 'employees' ? 'primary' : 'outline'}
              onClick={() => setDetailTab('employees')}
            >
              <Users className="h-3.5 w-3.5" /> Employees &amp; Calling DIDs ({agencyStaff.length})
            </Button>
            <Button
              size="sm"
              variant={detailTab === 'subscription' ? 'primary' : 'outline'}
              onClick={() => setDetailTab('subscription')}
            >
              <Crown className="h-3.5 w-3.5" /> Subscription &amp; Usage
            </Button>
            <Button
              size="sm"
              variant={detailTab === 'voice-calling' ? 'primary' : 'outline'}
              onClick={() => setDetailTab('voice-calling')}
            >
              <Lock className="h-3.5 w-3.5" /> Voice Calling
            </Button>
            <Button
              size="sm"
              variant={detailTab === 'audit' ? 'primary' : 'outline'}
              onClick={() => setDetailTab('audit')}
            >
              <History className="h-3.5 w-3.5" /> Credential Audit History ({auditLogs.length})
            </Button>
          </div>

          {detailTab === 'subscription' && (
            <Card className="space-y-5 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-text">
                    <Crown className="h-4 w-4 text-primary" />
                    {selectedAgency.subscription
                      ? `${selectedAgency.subscription.planName} Plan — ${selectedAgency.subscription.billingCycle}`
                      : 'No Active Subscription Plan'}
                  </h3>
                  {selectedAgency.subscription && (
                    <p className="text-xs text-text-muted">
                      Validity: {selectedAgency.subscription.startDate} →{' '}
                      {selectedAgency.subscription.endDate} (
                      {selectedAgency.subscription.daysRemaining} days remaining)
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    const sub = selectedAgency.subscription;
                    const defaultPlan = plans.find((p) => p.status === 'active') || plans[0];
                    setSubForm({
                      planId: sub?.planId || defaultPlan?.id || '',
                      billingCycle: sub?.billingCycle || 'monthly',
                      customPrice: sub ? String(sub.customPrice) : String(defaultPlan?.monthlyPrice ?? ''),
                      customMaxSeats: sub
                        ? String(sub.customMaxSeats)
                        : String(defaultPlan?.maxEmployeeSeats ?? selectedAgency.maxSeats),
                      endDate:
                        sub?.endDate ||
                        new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
                      paymentStatus: sub?.paymentStatus || 'paid',
                      subscriptionStatus: sub?.subscriptionStatus || 'active',
                    });
                    setShowSubModal(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" /> Assign / Change Subscription Plan
                </Button>
              </div>

              {selectedAgency.subscription && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-xl border border-border bg-bg p-3 text-xs">
                      <p className="text-text-muted">Effective Price</p>
                      <p className="mt-1 text-lg font-bold text-text">
                        ₹{selectedAgency.subscription.customPrice.toLocaleString('en-IN')}{' '}
                        <span className="text-xs font-normal text-text-muted">
                          / {selectedAgency.subscription.billingCycle === 'annual' ? 'year' : 'month'}
                        </span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-bg p-3 text-xs">
                      <p className="text-text-muted">Payment Status</p>
                      <div className="mt-1">
                        <Badge
                          variant={
                            selectedAgency.subscription.paymentStatus === 'paid'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {selectedAgency.subscription.paymentStatus}
                        </Badge>
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-bg p-3 text-xs">
                      <p className="text-text-muted">Subscription Status</p>
                      <div className="mt-1">
                        <Badge
                          variant={
                            selectedAgency.subscription.subscriptionStatus === 'active'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {selectedAgency.subscription.subscriptionStatus}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {[
                      {
                        label: 'Employee Seats Used',
                        used: selectedAgency.usedSeats ?? 0,
                        max: selectedAgency.subscription.customMaxSeats || 1,
                        display: `${selectedAgency.usedSeats ?? 0} / ${selectedAgency.subscription.customMaxSeats} Seats Used`,
                      },
                      {
                        label: 'Voice Credits Used',
                        used: selectedAgency.subscription.creditsUsed,
                        max: selectedAgency.subscription.creditsAllocated || 1,
                        display: `₹${selectedAgency.subscription.creditsUsed.toFixed(2)} / ₹${selectedAgency.subscription.creditsAllocated.toFixed(2)} Credits Used`,
                      },
                      {
                        label: 'Calling DIDs Used',
                        used: selectedAgency.assignedNumbersCount ?? 0,
                        max: selectedAgency.subscription.includedCallingDids || 1,
                        display: `${selectedAgency.assignedNumbersCount ?? 0} / ${selectedAgency.subscription.includedCallingDids} DIDs Assigned`,
                      },
                    ].map((bar) => {
                      const pct = Math.min(100, Math.round((bar.used / Math.max(1, bar.max)) * 100));
                      return (
                        <div key={bar.label} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-text">{bar.label}</span>
                            <span className="font-mono text-text-secondary">{bar.display}</span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-bg-muted">
                            <div
                              className={`h-full rounded-full transition-all ${
                                pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warning' : 'bg-primary'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </Card>
          )}

          {/* Section B: Agency Employees & Assigned Numbers Table */}
          {detailTab === 'employees' && (
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-text-muted" />
                  <input
                    type="text"
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                    placeholder="Filter employees or DID..."
                    className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface pl-8 pr-3 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setBulkAddRows([]);
                      setShowBulkAddEmpModal(true);
                    }}
                  >
                    <Users className="h-4 w-4" /> Bulk Add / Import Employees
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setAddEmpForm((f) => ({
                        ...f,
                        assignedMobileNumber:
                          selectedAgency.defaultDid || selectedAgency.primaryAdmin?.assignedDid || '',
                      }));
                      setShowAddEmpModal(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Add Employee / Sub-Account
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-text-muted">
                      <th className="py-2 pr-3 font-medium">User ID</th>
                      <th className="py-2 pr-3 font-medium">Emp. Name</th>
                      <th className="py-2 pr-3 font-medium">Login Email</th>
                      <th className="py-2 pr-3 font-medium">Role</th>
                      <th className="py-2 pr-3 font-medium">Assigned Calling DID&apos;s</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredEmployees.map((emp) => (
                      <tr key={emp.id}>
                        <td className="py-3 pr-3 font-mono text-[11px] text-text-muted">
                          {emp.employeeCode || emp.id}
                        </td>
                        <td className="py-3 pr-3 font-semibold text-text">{emp.name}</td>
                        <td className="py-3 pr-3 text-text-secondary">{emp.email}</td>
                        <td className="py-3 pr-3">
                          <Badge variant="primary">{emp.role}</Badge>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[11px]">
                          {emp.assignedMobileNumber || 'Unassigned'}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant={emp.active ? 'success' : 'danger'}>
                            {emp.active ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditEmpTarget(emp);
                                setEditEmpForm({
                                  name: emp.name,
                                  role: emp.role,
                                  team: emp.team,
                                  active: emp.active,
                                  assignedMobileNumber: emp.assignedMobileNumber || '',
                                  newPassword: '',
                                });
                              }}
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Remove ${emp.name}`}
                              onClick={() => setDeleteEmpTarget(emp)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-danger" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {detailTab === 'voice-calling' && selectedAgency && (
            <AgencyVoiceCallingTab agencyId={selectedAgency.id} />
          )}

          {/* Section D: Credential Audit History */}
          {detailTab === 'audit' && (
            <Card className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-text">
                Credential Audit History (Immutable — Super Admin Only)
              </h3>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-text-muted">
                  No credential changes recorded for this agency yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="py-2 pr-3 font-medium">Timestamp</th>
                        <th className="py-2 pr-3 font-medium">Actor</th>
                        <th className="py-2 pr-3 font-medium">Target User</th>
                        <th className="py-2 pr-3 font-medium">Action</th>
                        <th className="py-2 pr-3 font-medium">Email Metadata</th>
                        <th className="py-2 font-medium">IP Address</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 pr-3 text-[11px] text-text-muted">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 font-medium">{log.actorName || log.actorUserId}</td>
                          <td className="py-2.5 pr-3 font-medium">{log.targetName || log.targetUserId}</td>
                          <td className="py-2.5 pr-3">
                            <Badge variant="info">{ACTION_LABEL[log.actionType]}</Badge>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px]">
                            {log.oldEmail && log.newEmail
                              ? `${log.oldEmail} → ${log.newEmail}`
                              : log.newEmail || 'Password only'}
                          </td>
                          <td className="py-2.5 font-mono text-[11px] text-text-muted">
                            {log.ipAddress || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ── MODAL: ONBOARD NEW AGENCY ── */}
      {showOnboardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Onboard New Recovery Agency</h2>
              <button type="button" onClick={() => setShowOnboardModal(false)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleOnboardAgency} autoComplete="off" className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-text-muted">Agency Name *</label>
                <input
                  required
                  placeholder="e.g., ANV Communications"
                  value={onboardForm.agencyName}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, agencyName: e.target.value }))}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-text-muted">
                    Primary Agency Admin Name *
                  </label>
                  <input
                    required
                    autoComplete="off"
                    placeholder="Full Name"
                    value={onboardForm.adminName}
                    onChange={(e) => setOnboardForm((f) => ({ ...f, adminName: e.target.value }))}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">
                    Admin Login Email *
                  </label>
                  <input
                    required
                    type="email"
                    name="new-agency-admin-email"
                    autoComplete="off"
                    placeholder="admin@agency.com"
                    value={onboardForm.adminEmail}
                    onChange={(e) => setOnboardForm((f) => ({ ...f, adminEmail: e.target.value }))}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-text-muted">Admin Password *</label>
                <input
                  required
                  type="password"
                  name="new-agency-admin-password"
                  autoComplete="new-password"
                  placeholder="Strong password"
                  value={onboardForm.adminPassword}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, adminPassword: e.target.value }))}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
                <p className="mt-1 text-[11px] text-text-muted">{PASSWORD_POLICY_HINT}</p>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="font-medium text-text-muted">
                    Assigned VOBIZ Calling DID ({vobizNumbers.length} available)
                  </label>
                  <button
                    type="button"
                    onClick={() => void refreshVobizNumbers(true)}
                    disabled={refreshingVobiz}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${refreshingVobiz ? 'animate-spin' : ''}`} />
                    {refreshingVobiz ? 'Syncing VOBIZ...' : 'Sync VOBIZ Numbers'}
                  </button>
                </div>
                <select
                  value={onboardForm.assignedDid}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, assignedDid: e.target.value }))}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3 font-mono"
                >
                  <option value="">Select purchased VOBIZ DID (or leave unassigned)</option>
                  {vobizNumbers.map((n) => (
                    <option key={n.number} value={n.number}>
                      {n.number}
                      {n.region ? ` — ${n.region}` : ''}
                      {n.assignedUserId ? ' (Shared / In Use)' : ' (Available)'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-text-muted">
                    Subscription Plan *
                  </label>
                  <select
                    required
                    value={onboardForm.planId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      const chosen = plans.find((p) => p.id === pid);
                      setOnboardForm((f) => ({
                        ...f,
                        planId: pid,
                        customPrice: chosen
                          ? String(
                              f.billingCycle === 'annual'
                                ? chosen.annualPrice ?? chosen.monthlyPrice * 12
                                : chosen.monthlyPrice,
                            )
                          : '',
                      }));
                    }}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    {plans
                      .filter((p) => p.status === 'active')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.planName} (₹{p.monthlyPrice}/mo • {p.maxEmployeeSeats} seats)
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Billing Cycle</label>
                  <select
                    value={onboardForm.billingCycle}
                    onChange={(e) => {
                      const cycle = e.target.value as BillingCycle;
                      const chosen = plans.find((p) => p.id === onboardForm.planId);
                      setOnboardForm((f) => ({
                        ...f,
                        billingCycle: cycle,
                        customPrice: chosen
                          ? String(
                              cycle === 'annual'
                                ? chosen.annualPrice ?? chosen.monthlyPrice * 12
                                : chosen.monthlyPrice,
                            )
                          : f.customPrice,
                      }));
                    }}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">
                    Custom Price (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Auto from plan"
                    value={onboardForm.customPrice}
                    onChange={(e) => setOnboardForm((f) => ({ ...f, customPrice: e.target.value }))}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
              </div>

              <BulkEmployeeGrid
                rows={onboardEmployees}
                onChange={setOnboardEmployees}
                inheritedDid={onboardForm.assignedDid}
                maxAdditionalSeats={
                  plans.find((p) => p.id === onboardForm.planId)?.maxEmployeeSeats ?? 5
                }
                defaultDomain={onboardForm.adminEmail.split('@')[1] || 'agency.com'}
                onError={(msg) =>
                  addToast({ title: 'Employee Setup', description: msg, variant: 'error' })
                }
              />

              <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-bg-surface/95 pt-3 pb-1">
                <Button type="button" variant="outline" onClick={() => setShowOnboardModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" className="shrink-0 whitespace-nowrap">
                  Create Agency
                  {onboardEmployees.length > 0 ? ` (+${onboardEmployees.length} Employees)` : ''}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── MODAL: EDIT AGENCY ── */}
      {editAgencyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Edit Agency</h2>
              <button type="button" onClick={() => setEditAgencyTarget(null)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleUpdateAgency} className="space-y-3 text-xs">
              <input
                required
                value={editAgencyForm.agencyName}
                onChange={(e) => setEditAgencyForm((f) => ({ ...f, agencyName: e.target.value }))}
                placeholder="Agency Name"
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <input
                value={editAgencyForm.registrationNumber}
                onChange={(e) =>
                  setEditAgencyForm((f) => ({ ...f, registrationNumber: e.target.value }))
                }
                placeholder="Registration No."
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <input
                required
                type="email"
                value={editAgencyForm.contactEmail}
                onChange={(e) => setEditAgencyForm((f) => ({ ...f, contactEmail: e.target.value }))}
                placeholder="Contact Email"
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <input
                required
                value={editAgencyForm.contactPhone}
                onChange={(e) => setEditAgencyForm((f) => ({ ...f, contactPhone: e.target.value }))}
                placeholder="Contact Phone"
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  type="number"
                  min={1}
                  value={editAgencyForm.maxSeats}
                  onChange={(e) =>
                    setEditAgencyForm((f) => ({ ...f, maxSeats: Number(e.target.value) }))
                  }
                  className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3"
                />
                <select
                  value={editAgencyForm.status}
                  onChange={(e) =>
                    setEditAgencyForm((f) => ({
                      ...f,
                      status: e.target.value as 'active' | 'suspended',
                    }))
                  }
                  className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3"
                >
                  <option value="active">active</option>
                  <option value="suspended">suspended</option>
                </select>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="font-medium text-text-muted">
                    Primary Admin VOBIZ Calling DID
                  </label>
                  <button
                    type="button"
                    onClick={() => void refreshVobizNumbers(true)}
                    disabled={refreshingVobiz}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${refreshingVobiz ? 'animate-spin' : ''}`} />
                    {refreshingVobiz ? 'Syncing...' : 'Sync VOBIZ Numbers'}
                  </button>
                </div>
                <select
                  value={editAgencyForm.assignedDid}
                  onChange={(e) => setEditAgencyForm((f) => ({ ...f, assignedDid: e.target.value }))}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3 font-mono"
                >
                  <option value="">Unassigned</option>
                  {vobizNumbers.map((n) => (
                    <option key={n.number} value={n.number}>
                      {n.number}
                      {n.region ? ` — ${n.region}` : ''}
                      {n.assignedUserId ? ' (Shared / In Use)' : ' (Available)'}
                    </option>
                  ))}
                </select>
                <label className="mt-2 flex items-center gap-2 text-xs text-text-muted">
                  <input
                    type="checkbox"
                    checked={editAgencyForm.cascadeToEmployees}
                    onChange={(e) =>
                      setEditAgencyForm((f) => ({ ...f, cascadeToEmployees: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded border-border"
                  />
                  Apply new DID to all existing employees in this agency
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditAgencyTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit">Save Changes</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── MODAL: EDIT ADMIN CREDENTIALS / RESET PASSWORD ── */}
      {credModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">
                Update Credentials — {credModalUser.name}
              </h2>
              <button type="button" onClick={() => setCredModalUser(null)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleSaveCredentials} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-text-muted">Login Email</label>
                <input
                  required
                  type="email"
                  value={credForm.email}
                  onChange={(e) => setCredForm((f) => ({ ...f, email: e.target.value }))}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-text-muted">
                  New Password (leave blank to keep current)
                </label>
                <input
                  type="password"
                  value={credForm.password}
                  onChange={(e) => setCredForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="New strong password..."
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
                <p className="mt-1 text-[11px] text-text-muted">{PASSWORD_POLICY_HINT}</p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setCredModalUser(null)}>
                  Cancel
                </Button>
                <Button type="submit">Save &amp; Invalidate Active Sessions</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── MODAL: ADD EMPLOYEE / SUB-ACCOUNT ── */}
      {showAddEmpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Add Employee / Sub-Account</h2>
              <button type="button" onClick={() => setShowAddEmpModal(false)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleAddEmployee} className="space-y-3 text-xs">
              <input
                required
                placeholder="Employee Full Name"
                value={addEmpForm.name}
                onChange={(e) => setAddEmpForm((f) => ({ ...f, name: e.target.value }))}
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <input
                required
                type="email"
                placeholder="Login Email"
                value={addEmpForm.email}
                onChange={(e) => setAddEmpForm((f) => ({ ...f, email: e.target.value }))}
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <div>
                <input
                  required
                  type="password"
                  placeholder="Initial Password"
                  value={addEmpForm.password}
                  onChange={(e) => setAddEmpForm((f) => ({ ...f, password: e.target.value }))}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
                <p className="mt-1 text-[11px] text-text-muted">{PASSWORD_POLICY_HINT}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={addEmpForm.role}
                  onChange={(e) => setAddEmpForm((f) => ({ ...f, role: e.target.value as Role }))}
                  className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3"
                >
                  <option value="Employee">Employee</option>
                  <option value="Agency Admin">Agency Admin</option>
                  <option value="Manager">Manager</option>
                  <option value="FOS">FOS</option>
                </select>
                <input
                  required
                  placeholder="Team"
                  value={addEmpForm.team}
                  onChange={(e) => setAddEmpForm((f) => ({ ...f, team: e.target.value }))}
                  className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3"
                />
              </div>
              <input
                placeholder="Optional Initial Calling DID (+91...)"
                value={addEmpForm.assignedMobileNumber}
                onChange={(e) =>
                  setAddEmpForm((f) => ({ ...f, assignedMobileNumber: e.target.value }))
                }
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowAddEmpModal(false)}>
                  Cancel
                </Button>
                <Button type="submit">Create Employee</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── MODAL: BULK ADD / IMPORT EMPLOYEES ── */}
      {showBulkAddEmpModal && selectedAgency && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">
                Bulk Add / Import Employees — {selectedAgency.agencyName}
              </h2>
              <button type="button" onClick={() => setShowBulkAddEmpModal(false)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleBulkAddEmployees} className="space-y-4 text-xs">
              <BulkEmployeeGrid
                rows={bulkAddRows}
                onChange={setBulkAddRows}
                inheritedDid={
                  selectedAgency.defaultDid || selectedAgency.primaryAdmin?.assignedDid || ''
                }
                maxAdditionalSeats={Math.max(
                  0,
                  selectedAgency.maxSeats -
                    (selectedAgency.usedSeats ??
                      agencyUsers.filter(
                        (e) => e.active && e.role !== 'Agency Admin' && e.role !== 'Admin',
                      ).length),
                )}
                defaultDomain={selectedAgency.contactEmail.split('@')[1] || 'agency.com'}
                onError={(msg) =>
                  addToast({ title: 'Bulk Import', description: msg, variant: 'error' })
                }
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowBulkAddEmpModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={bulkAddRows.length === 0}>
                  Create {bulkAddRows.length} Employee{bulkAddRows.length === 1 ? '' : 's'}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── MODAL: EDIT EMPLOYEE ── */}
      {editEmpTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Edit Employee — {editEmpTarget.name}</h2>
              <button type="button" onClick={() => setEditEmpTarget(null)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleEditEmployee} className="space-y-3 text-xs">
              <input
                required
                value={editEmpForm.name}
                onChange={(e) => setEditEmpForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Full Name"
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={editEmpForm.role}
                  onChange={(e) => setEditEmpForm((f) => ({ ...f, role: e.target.value as Role }))}
                  className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3"
                >
                  <option value="Employee">Employee</option>
                  <option value="Agency Admin">Agency Admin</option>
                  <option value="Manager">Manager</option>
                  <option value="FOS">FOS</option>
                </select>
                <input
                  required
                  value={editEmpForm.team}
                  onChange={(e) => setEditEmpForm((f) => ({ ...f, team: e.target.value }))}
                  placeholder="Team"
                  className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3"
                />
              </div>
              <input
                value={editEmpForm.assignedMobileNumber}
                onChange={(e) =>
                  setEditEmpForm((f) => ({ ...f, assignedMobileNumber: e.target.value }))
                }
                placeholder="Assigned 1-to-1 Calling DID (+91... or empty to unassign)"
                className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
              <div>
                <input
                  type="password"
                  value={editEmpForm.newPassword}
                  onChange={(e) => setEditEmpForm((f) => ({ ...f, newPassword: e.target.value }))}
                  placeholder="Reset Password (optional)"
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
                <p className="mt-1 text-[11px] text-text-muted">{PASSWORD_POLICY_HINT}</p>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={editEmpForm.active}
                  onChange={(e) => setEditEmpForm((f) => ({ ...f, active: e.target.checked }))}
                />
                Active Account
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditEmpTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit">Save Changes</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── MODAL: ASSIGN / CHANGE SUBSCRIPTION PLAN ── */}
      {showSubModal && selectedAgency && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">
                Assign / Change Subscription — {selectedAgency.agencyName}
              </h2>
              <button type="button" onClick={() => setShowSubModal(false)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleSaveSubscription} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-text-muted">Subscription Plan</label>
                <select
                  required
                  value={subForm.planId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const chosen = plans.find((p) => p.id === pid);
                    setSubForm((f) => ({
                      ...f,
                      planId: pid,
                      customMaxSeats: chosen ? String(chosen.maxEmployeeSeats) : f.customMaxSeats,
                      customPrice: chosen
                        ? String(
                            f.billingCycle === 'annual'
                              ? chosen.annualPrice ?? chosen.monthlyPrice * 12
                              : chosen.monthlyPrice,
                          )
                        : f.customPrice,
                    }));
                  }}
                  className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.planName} (₹{p.monthlyPrice}/mo • {p.maxEmployeeSeats} seats)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Billing Cycle</label>
                  <select
                    value={subForm.billingCycle}
                    onChange={(e) => {
                      const cycle = e.target.value as BillingCycle;
                      const chosen = plans.find((p) => p.id === subForm.planId);
                      setSubForm((f) => ({
                        ...f,
                        billingCycle: cycle,
                        customPrice: chosen
                          ? String(
                              cycle === 'annual'
                                ? chosen.annualPrice ?? chosen.monthlyPrice * 12
                                : chosen.monthlyPrice,
                            )
                          : f.customPrice,
                      }));
                    }}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Effective Price (₹)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={subForm.customPrice}
                    onChange={(e) => setSubForm((f) => ({ ...f, customPrice: e.target.value }))}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Max Seats</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={subForm.customMaxSeats}
                    onChange={(e) => setSubForm((f) => ({ ...f, customMaxSeats: e.target.value }))}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Renewal / Expiry Date</label>
                  <input
                    required
                    type="date"
                    value={subForm.endDate}
                    onChange={(e) => setSubForm((f) => ({ ...f, endDate: e.target.value }))}
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Payment Status</label>
                  <select
                    value={subForm.paymentStatus}
                    onChange={(e) =>
                      setSubForm((f) => ({ ...f, paymentStatus: e.target.value as PaymentStatus }))
                    }
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    <option value="paid">paid</option>
                    <option value="pending">pending</option>
                    <option value="overdue">overdue</option>
                    <option value="trial">trial</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Subscription Status</label>
                  <select
                    value={subForm.subscriptionStatus}
                    onChange={(e) =>
                      setSubForm((f) => ({
                        ...f,
                        subscriptionStatus: e.target.value as SubscriptionStatus,
                      }))
                    }
                    className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    <option value="active">active</option>
                    <option value="expiring_soon">expiring_soon</option>
                    <option value="expired">expired</option>
                    <option value="suspended">suspended</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowSubModal(false)}>
                  Cancel
                </Button>
                <Button type="submit">Save Subscription</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteAgencyTarget)}
        title="Delete Recovery Agency?"
        description={`Remove "${deleteAgencyTarget?.agencyName}" and all its sub-accounts and DID mappings?`}
        confirmLabel="Delete Agency"
        onCancel={() => setDeleteAgencyTarget(null)}
        onConfirm={() => void handleDeleteAgency()}
      />

      <ConfirmDialog
        open={Boolean(deleteEmpTarget)}
        title="Remove Employee?"
        description={`Remove ${deleteEmpTarget?.name} (${deleteEmpTarget?.email}) and release their assigned DID back to the agency pool?`}
        confirmLabel="Remove"
        onCancel={() => setDeleteEmpTarget(null)}
        onConfirm={() => void handleDeleteEmployee()}
      />
    </div>
  );
}
