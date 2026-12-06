import { useCallback, useEffect, useState } from 'react';
import { Headphones, Mic, PhoneOff, Radio, Users } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import { TelephonyCall } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';

interface EndpointStatus {
  id: string;
  username: string;
  sipUri: string;
  agentName: string;
  registered: boolean;
}

export function SupervisorBoardPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [activeCalls, setActiveCalls] = useState<TelephonyCall[]>([]);
  const [queueLength, setQueueLength] = useState(0);
  const [avgWaitSec, setAvgWaitSec] = useState(0);
  const [endpoints, setEndpoints] = useState<EndpointStatus[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        activeCalls: TelephonyCall[];
        queueLength: number;
        avgWaitSec: number;
        endpoints: EndpointStatus[];
      }>('/telephony/supervisor/live');
      setActiveCalls(res.activeCalls);
      setQueueLength(res.queueLength);
      setAvgWaitSec(res.avgWaitSec);
      setEndpoints(res.endpoints);
    } catch (err) {
      addToast({
        title: 'Supervisor access required',
        description: err instanceof Error ? err.message : 'Admin or Manager role required',
        variant: 'warning',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void load();
    const socket = getSocket();
    const refresh = () => void load();
    socket.on('call:incoming', refresh);
    socket.on('call:updated', refresh);
    socket.on('call:ended', refresh);
    return () => {
      socket.off('call:incoming', refresh);
      socket.off('call:updated', refresh);
      socket.off('call:ended', refresh);
    };
  }, [load]);

  const handleControl = async (callUuid: string, mode: 'listen' | 'whisper' | 'barge' | 'force-end') => {
    await apiFetch(`/telephony/supervisor/${encodeURIComponent(callUuid)}/control`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
    addToast({ title: `Supervisor action: ${mode}`, variant: 'success' });
    void load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Supervisor Live Calls Board"
        breadcrumbs={['Telephony', 'Supervisor Board']}
        onRefresh={() => void load()}
        refreshing={loading}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-text-muted">Active Calls</p>
          <p className="mt-1 text-2xl font-bold text-primary">{activeCalls.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-text-muted">Inbound Queue Length</p>
          <p className="mt-1 text-2xl font-bold text-warning-fg">{queueLength}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-text-muted">Avg Queue Wait</p>
          <p className="mt-1 text-2xl font-bold text-text">{avgWaitSec}s</p>
        </Card>
      </div>

      <Card data-tour="supervisor-content" className="p-5">
        <h2 className="mb-4 text-base font-semibold text-text">Live Calls ({activeCalls.length})</h2>
        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : activeCalls.length === 0 ? (
          <EmptyState
            title="No active calls right now"
            description="Place an outbound call or receive a live VOBIZ inbound call from the softphone to monitor live."
          />
        ) : (
          <div className="space-y-3">
            {activeCalls.map((c) => (
              <div
                key={c.callUuid}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg/60 p-4 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant={c.status === 'in-progress' ? 'success' : 'warning'}>{c.status}</Badge>
                    <span className="font-bold text-text">{c.agentName || 'Agent'}</span>
                    <span className="text-text-muted">↔ {c.customerName || c.maskedTo}</span>
                  </div>
                  <p className="mt-1 text-text-muted">
                    {c.direction.toUpperCase()} • {c.accountNumber || 'Lead'} • Mode: {c.supervisorMode || 'none'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => void handleControl(c.callUuid, 'listen')}>
                    <Headphones className="h-3.5 w-3.5" /> Listen
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void handleControl(c.callUuid, 'whisper')}>
                    <Mic className="h-3.5 w-3.5" /> Whisper
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void handleControl(c.callUuid, 'barge')}>
                    <Radio className="h-3.5 w-3.5" /> Barge
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => void handleControl(c.callUuid, 'force-end')}>
                    <PhoneOff className="h-3.5 w-3.5" /> Force End
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card data-tour="supervisor-content" className="p-5">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-text">
          <Users className="h-4 w-4 text-primary" /> Agent SIP Endpoint Health
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {endpoints.map((ep) => (
            <div key={ep.id} className="rounded-xl border border-border bg-bg/50 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-text">{ep.agentName}</span>
                <Badge variant={ep.registered ? 'success' : 'danger'}>
                  {ep.registered ? 'Registered' : 'Offline'}
                </Badge>
              </div>
              <p className="mt-1 truncate text-[11px] text-text-muted">{ep.sipUri}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
