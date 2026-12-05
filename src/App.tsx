import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Skeleton } from '@/components/ui/Primitives';
import { useAuthStore } from '@/store/useAuthStore';
import { applyAppearanceToDom } from '@/store/useUIStore';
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
const SmartObdPage = lazy(() =>
  import('@/features/smart-obd/SmartObdPage').then((m) => ({
    default: m.SmartObdPage,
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

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((s) => s.token);
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    applyAppearanceToDom('light');
  }, []);

  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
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
            <Route path="payments" element={<PaymentsPage />} />
            <Route path="call-logs" element={<CallLogPage />} />
            <Route path="supervisor-board" element={<SupervisorBoardPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="voice-credits" element={<VoiceCreditsPage />} />
            <Route path="my-employees" element={<MyEmployeesPage />} />
            <Route path="telephony-settings" element={<TelephonySettingsPage />} />
            <Route path="portfolio-settings" element={<PortfolioSettingsPage />} />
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
    </BrowserRouter>
  );
}

export default App;
