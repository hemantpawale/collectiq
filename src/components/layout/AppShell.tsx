import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { ToastContainer } from '@/components/ui/Primitives';
import { SoftphoneWidget } from '@/components/telephony/SoftphoneWidget';
import { useRealtimeConnection } from '@/hooks/useRealtimeConnection';

export function AppShell() {
  useRealtimeConnection();

  return (
    <div className="flex min-h-screen bg-bg text-text">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 p-4 lg:p-7">
          <div className="mx-auto max-w-[1600px] space-y-6">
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
