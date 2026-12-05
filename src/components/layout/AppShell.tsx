import { AlertTriangle } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { ToastContainer } from '@/components/ui/Primitives';
import { SoftphoneWidget } from '@/components/telephony/SoftphoneWidget';
import { useRealtimeConnection } from '@/hooks/useRealtimeConnection';
import { useAuthStore } from '@/store/useAuthStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';

export function AppShell() {
  useRealtimeConnection();
  const userRole = useAuthStore((s) => s.user?.role);
  const { walletBalanceInr, lowWalletWarningInr } = useTelephonyStore();
  const showLowCreditBanner =
    userRole === 'Super Admin' &&
    lowWalletWarningInr > 0 &&
    walletBalanceInr < lowWalletWarningInr;

  return (
    <div className="flex min-h-screen bg-bg text-text">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 p-4 lg:p-7">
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
            <Outlet />
          </div>
        </main>
      </div>
      <CommandPalette />
      <SoftphoneWidget />
      <ToastContainer />
    </div>
  );
}
