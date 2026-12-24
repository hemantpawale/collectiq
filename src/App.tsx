import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { AuthProvider } from '@/components/auth/AuthProvider';
import { Skeleton } from '@/components/ui/Primitives';
import { useAuthStore } from '@/store/useAuthStore';
import { applyAppearanceToDom, useUIStore } from '@/store/useUIStore';
import { LoginPage } from '@/features/auth/LoginPage';

const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const DashboardAccountsPage = lazy(() =>
  import('@/features/dashboard/DashboardAccountsPage').then((m) => ({
    default: m.DashboardAccountsPage,
  })),
);
const AnalysisPage = lazy(() =>
  import('@/features/dashboard/AnalysisPage').then((m) => ({ default: m.AnalysisPage })),
);
const SearchAccountsPage = lazy(() =>
  import('@/features/dashboard/SearchAccountsPage').then((m) => ({
    default: m.SearchAccountsPage,
  })),
);
const AllocationsPage = lazy(() =>
  import('@/features/allocations/AllocationsPage').then((m) => ({ default: m.AllocationsPage })),
);
const FieldWorkPage = lazy(() =>
  import('@/features/field-work/FieldWorkPage').then((m) => ({ default: m.FieldWorkPage })),
);
const TasksPage = lazy(() =>
  import('@/features/tasks/TasksPage').then((m) => ({ default: m.TasksPage })),
);
const PaymentsPage = lazy(() =>
  import('@/features/payments/PaymentsPage').then((m) => ({ default: m.PaymentsPage })),
);
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const HistoryPage = lazy(() =>
  import('@/features/history/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const AdministrationPage = lazy(() =>
  import('@/features/admin/AdministrationPage').then((m) => ({
    default: m.AdministrationPage,
  })),
);
const SubscriptionPlansPage = lazy(() =>
  import('@/features/admin/SubscriptionPlansPage').then((m) => ({
    default: m.SubscriptionPlansPage,
  })),
);
const MyEmployeesPage = lazy(() =>
  import('@/features/admin/MyEmployeesPage').then((m) => ({
    default: m.MyEmployeesPage,
  })),
);
const InvoicesPage = lazy(() =>
  import('@/features/admin/InvoicesPage').then((m) => ({
    default: m.InvoicesPage,
  })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({
    default: m.SettingsPage,
  })),
);
const ModulePage = lazy(() =>
  import('@/features/modules/ModulePage').then((m) => ({ default: m.ModulePage })),
);
const CallLogPage = lazy(() =>
  import('@/features/telephony/CallLogPage').then((m) => ({ default: m.CallLogPage })),
);
const SupervisorBoardPage = lazy(() =>
  import('@/features/telephony/SupervisorBoardPage').then((m) => ({
    default: m.SupervisorBoardPage,
  })),
);
const TelephonySettingsPage = lazy(() =>
  import('@/features/telephony/TelephonySettingsPage').then((m) => ({
    default: m.TelephonySettingsPage,
  })),
);
const VoiceCreditsPage = lazy(() =>
  import('@/features/telephony/VoiceCreditsPage').then((m) => ({
    default: m.VoiceCreditsPage,
  })),
);
const PortfolioSettingsPage = lazy(() =>
  import('@/features/portfolio/PortfolioSettingsPage').then((m) => ({
    default: m.PortfolioSettingsPage,
  })),
);
const SetDpCodesPage = lazy(() =>
  import('@/features/portfolio/pages/DpAndToolsPages').then((m) => ({ default: m.SetDpCodesPage })),
);
const ExcelToCsvPage = lazy(() =>
  import('@/features/portfolio/pages/DpAndToolsPages').then((m) => ({ default: m.ExcelToCsvPage })),
);
const CreatePortfolioPage = lazy(() =>
  import('@/features/portfolio/pages/CreateAndValuesPages').then((m) => ({ default: m.CreatePortfolioPage })),
);
const SetValuesPage = lazy(() =>
  import('@/features/portfolio/pages/CreateAndValuesPages').then((m) => ({ default: m.SetValuesPage })),
);
const TransferAccountsPage = lazy(() =>
  import('@/features/portfolio/pages/PortfolioOpsPages').then((m) => ({ default: m.TransferAccountsPage })),
);
const PortfolioListPage = lazy(() =>
  import('@/features/portfolio/pages/PortfolioOpsPages').then((m) => ({ default: m.PortfolioListPage })),
);
const RevertPolicyPage = lazy(() =>
  import('@/features/portfolio/pages/PortfolioOpsPages').then((m) => ({ default: m.RevertPolicyPage })),
);
const ArchivePortfolioPage = lazy(() =>
  import('@/features/portfolio/pages/PortfolioOpsPages').then((m) => ({ default: m.ArchivePortfolioPage })),
);
const RandomAllocationPage = lazy(() =>
  import('@/features/portfolio/pages/AllocationAndFormatPages').then((m) => ({ default: m.RandomAllocationPage })),
);
const ShuffleRevertPage = lazy(() =>
  import('@/features/portfolio/pages/AllocationAndFormatPages').then((m) => ({ default: m.ShuffleRevertPage })),
);
const DataVisibilityPage = lazy(() =>
  import('@/features/portfolio/pages/AllocationAndFormatPages').then((m) => ({ default: m.DataVisibilityPage })),
);
const CampaignFormatPage = lazy(() =>
  import('@/features/portfolio/pages/AllocationAndFormatPages').then((m) => ({ default: m.CampaignFormatPage })),
);
const ManualFormatPage = lazy(() =>
  import('@/features/portfolio/pages/AllocationAndFormatPages').then((m) => ({ default: m.ManualFormatPage })),
);
const MorePage = lazy(() =>
  import('@/components/mobile/MorePage').then((m) => ({ default: m.MorePage })),
);
const SmartObdPage = lazy(() =>
  import('@/features/smart-obd/SmartObdPage').then((m) => ({
    default: m.SmartObdPage,
  })),
);

const SelectPlanPage = lazy(() =>
  import('@/features/onboarding/SelectPlanPage').then((m) => ({
    default: m.SelectPlanPage,
  })),
);
const WorkspaceSetupPendingPage = lazy(() =>
  import('@/features/onboarding/WorkspaceSetupPendingPage').then((m) => ({
    default: m.WorkspaceSetupPendingPage,
  })),
);

function PageLoader() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-64 w-full rounded-card" />
    </div>
  );
}

function ProtectedRoute({
  children,
  allowPendingPlanRoute = false,
}: {
  children: React.ReactNode;
  allowPendingPlanRoute?: boolean;
}) {
  const authState = useAuthStore((s) => s.authState);
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  if (authState === 'initializing') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-2xl">
          <PageLoader />
        </div>
      </div>
    );
  }
  if (!token) return <Navigate to="/login" replace />;

  const isSuperAdmin = user?.role === 'Super Admin';
  const isAgencyAdmin = user?.role === 'Agency Admin' || user?.role === 'Admin';
  const isPendingPlan = !isSuperAdmin && user?.subscriptionStatus === 'pending';

  if (isPendingPlan) {
    if (isAgencyAdmin) {
      if (!allowPendingPlanRoute) {
        return <Navigate to="/select-plan" replace />;
      }
      return <>{children}</>;
    }
    return <WorkspaceSetupPendingPage />;
  }

  if (allowPendingPlanRoute) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function App() {
  const user = useAuthStore((s) => s.user);
  const canPortfolio =
    ['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ||
    user?.canUploadAndDelete !== false;
  const appearance = useUIStore((s) => s.appearance);
  useEffect(() => {
    applyAppearanceToDom(appearance);
    if (appearance !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyAppearanceToDom('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [appearance]);

  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/select-plan"
            element={
              <ProtectedRoute allowPendingPlanRoute>
                <SelectPlanPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="dashboard/accounts" element={<DashboardAccountsPage />} />
            <Route path="analysis" element={<AnalysisPage />} />
            <Route path="search-ac" element={<SearchAccountsPage mode="AC" />} />
            <Route path="search-cr" element={<SearchAccountsPage mode="CR" />} />
            <Route path="allocations" element={<AllocationsPage />} />
            <Route path="smart-rewards" element={<ModulePage moduleKey="smart-rewards" title="Smart Rewards" group="Smart Suite" />} />
            <Route path="smart-rmi" element={<ModulePage moduleKey="smart-rmi" title="SmartRMI" group="Smart Suite" />} />
            <Route path="assessment" element={<ModulePage moduleKey="assessment" title="Assessment" group="Smart Suite" />} />
            <Route path="milestone" element={<ModulePage moduleKey="milestone" title="Milestone" group="Smart Suite" />} />
            <Route path="smart-obd" element={<SmartObdPage />} />
            <Route path="field-work" element={<FieldWorkPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="tasks/:listType" element={<TasksPage />} />
            <Route path="payments" element={<PaymentsPage />} />
            <Route path="payments/:tab" element={<PaymentsPage />} />
            <Route path="call-logs" element={<CallLogPage />} />
            <Route path="supervisor-board" element={<SupervisorBoardPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="reports/:reportType" element={<ReportsPage />} />
            <Route path="more" element={<MorePage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="history/:viewKey" element={<HistoryPage />} />
            <Route path="voice-credits" element={<VoiceCreditsPage />} />
            <Route path="my-employees" element={<MyEmployeesPage />} />
            <Route
              path="invoices"
              element={
                ['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? (
                  <InvoicesPage />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="settings"
              element={
                ['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? (
                  <SettingsPage />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route path="telephony-settings" element={<TelephonySettingsPage />} />
            <Route
              path="portfolio-settings"
              element={canPortfolio ? <PortfolioSettingsPage /> : <Navigate to="/" replace />}
            />
            <Route path="portfolio-settings/dp-codes" element={canPortfolio ? <SetDpCodesPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/excel-to-csv" element={canPortfolio ? <ExcelToCsvPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/create" element={canPortfolio ? <CreatePortfolioPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/set-values" element={canPortfolio ? <SetValuesPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/transfer" element={canPortfolio ? <TransferAccountsPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/list" element={canPortfolio ? <PortfolioListPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/revert-policy" element={canPortfolio ? <RevertPolicyPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/random-allocation" element={['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? <RandomAllocationPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/shuffle-revert" element={['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? <ShuffleRevertPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/archive" element={['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? <ArchivePortfolioPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/data-visibility" element={['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? <DataVisibilityPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/campaign-format" element={['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? <CampaignFormatPage /> : <Navigate to="/" replace />} />
            <Route path="portfolio-settings/manual-format" element={['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(user?.role || '') ? <ManualFormatPage /> : <Navigate to="/" replace />} />
            <Route path="auto-allocation" element={<ModulePage moduleKey="auto-allocation" title="Auto Allocation" group="System" />} />
            <Route
              path="subscription-plans"
              element={
                user?.role === 'Super Admin' ? (
                  <SubscriptionPlansPage />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="administration"
              element={
                user?.role === 'Super Admin' ? <AdministrationPage /> : <Navigate to="/" replace />
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
