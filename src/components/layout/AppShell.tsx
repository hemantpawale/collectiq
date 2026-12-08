import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { useAppMode } from '@/hooks/useAppMode';
import { MobileShell } from '@/components/mobile/MobileShell';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { SpotlightTour } from '@/components/onboarding/SpotlightTour';
import { TourProvider } from '@/components/onboarding/TourProvider';
import { ToastContainer } from '@/components/ui/Primitives';
import { SoftphoneWidget } from '@/components/telephony/SoftphoneWidget';
import { useRealtimeConnection } from '@/hooks/useRealtimeConnection';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { MyPlanSummary } from '@/types';

export function AppShell() {
  useRealtimeConnection();
  const { isMobileApp, isTablet } = useAppMode();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const setMyPlan = useAuthStore((s) => s.setMyPlan);
  const userRole = user?.role;
  const { walletBalanceInr, lowWalletWarningInr } = useTelephonyStore();
  const accountDetailOpen = useUIStore((s) => s.accountDetailOpen);
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed);

  useEffect(() => {
    if (isTablet) {
      setSidebarCollapsed(true);
    }
  }, [isTablet, setSidebarCollapsed]);

  useEffect(() => {
    if (!token || !user || user.role === 'Super Admin') return;
    void apiFetch<{
      subscriptionStatus?: 'pending' | 'active' | 'suspended';
      plan: MyPlanSummary | null;
    }>('/subscription/status')
      .then((res) => {
        setMyPlan(res.plan);
        if (res.subscriptionStatus && res.subscriptionStatus !== user.subscriptionStatus) {
          useAuthStore.getState().setUser({
            ...user,
            subscriptionStatus: res.subscriptionStatus,
          });
        }
      })
      .catch(() => {});
  }, [token, user, setMyPlan]);
  const showLowCreditBanner =
    userRole === 'Super Admin' &&
    lowWalletWarningInr > 0 &&
    walletBalanceInr < lowWalletWarningInr;

  return (
    <TourProvider>
      {isMobileApp ? (
        <MobileShell>
          {showLowCreditBanner && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs font-medium text-warning-fg"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Low Voice Credits: ₹{walletBalanceInr.toFixed(2)}
              </span>
              <Link to="/voice-credits" className="font-semibold underline">
                Recharge
              </Link>
            </div>
          )}
          <Outlet />
        </MobileShell>
      ) : (
        <div className="flex h-[100dvh] w-full overflow-hidden bg-bg text-text">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <TopBar />
            <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 pb-24 lg:p-7 lg:pb-12">
              <div className="mx-auto max-w-[1600px] space-y-6">
                {showLowCreditBanner && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warning/40 bg-warning-soft px-4 py-3 text-xs font-medium text-warning-fg"
                  >
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Low Voice Credits: Your available balance is ₹{walletBalanceInr.toFixed(2)}. Please recharge your VOBIZ account to avoid call interruptions.
                    </span>
                    <Link
                      to="/voice-credits"
                      className="font-semibold underline hover:opacity-80"
                    >
                      View Voice Credits
                    </Link>
                  </div>
                )}
                <div className={accountDetailOpen ? 'hidden' : 'space-y-6'}>
                  <Outlet />
                </div>
                <div id="solvance-main-detail-slot" />
              </div>
            </main>
          </div>
          <CommandPalette />
        </div>
      )}
      <SoftphoneWidget />
      <SpotlightTour />
      <ToastContainer />
    </TourProvider>
  );
}
