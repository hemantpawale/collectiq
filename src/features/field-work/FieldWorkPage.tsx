import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Battery, MapPin, Phone } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { FosDetailDrawer } from '@/components/drawers/FosDetailDrawer';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import { useAuthStore } from '@/store/useAuthStore';
import { FosOfficer } from '@/types';
import { formatCurrency, formatTimeAgo } from '@/lib/utils';
import { CustomerTimeline } from './CustomerTimeline';
import { FeedbackDetailDrawer } from './FeedbackDetailDrawer';
import { FeedbackTab } from './FeedbackTab';
import { FieldVisitForm } from './FieldVisitForm';
import { getMapTileConfig } from './fieldStatusMeta';

type MapStyleKey = 'osm' | 'satellite' | 'carto';

export function FieldWorkPage() {
  const user = useAuthStore((s) => s.user);
  const isAgencyOrSuperAdmin =
    user?.role === 'Super Admin' ||
    user?.role === 'Agency Admin' ||
    user?.role === 'Admin' ||
    user?.role === 'Manager';

  const [activeTab, setActiveTab] = useState<'feedback' | 'tracking' | 'timeline' | 'submit'>(
    isAgencyOrSuperAdmin ? 'feedback' : 'submit',
  );
  const [timelineCustomerId, setTimelineCustomerId] = useState<string | null>(null);
  const [timelineVisitId, setTimelineVisitId] = useState<string | null>(null);

  const [officers, setOfficers] = useState<FosOfficer[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerFosId, setDrawerFosId] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>('osm');
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersRef = useRef<Record<string, L.CircleMarker>>({});

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ officers: FosOfficer[] }>('/field-work');
      setOfficers(res.officers);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const socket = getSocket();
    const onFosMove = (updated: FosOfficer) => {
      setOfficers((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    };
    socket.on('fos:location', onFosMove);
    return () => {
      socket.off('fos:location', onFosMove);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'tracking') return;
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, { zoomControl: true }).setView([18.5204, 73.8567], 11);
    const initial = getMapTileConfig(mapStyle);
    tileLayerRef.current = L.tileLayer(initial.url, {
      attribution: initial.attribution,
      ...(initial.subdomains ? { subdomains: initial.subdomains } : {}),
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersRef.current = {};
    };
  }, [activeTab, mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = getMapTileConfig(mapStyle);
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
      maxZoom: 19,
    }).addTo(map);
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const styles = getComputedStyle(document.documentElement);
    const primaryHex = styles.getPropertyValue('--primary').trim() || '#2563EB';
    const successHex = styles.getPropertyValue('--success').trim() || '#16A34A';
    const warningHex = styles.getPropertyValue('--warning').trim() || '#CA8A04';

    officers.forEach((fos) => {
      const color =
        fos.status === 'On Route'
          ? primaryHex
          : fos.status === 'At Customer'
            ? successHex
            : warningHex;
      const existing = markersRef.current[fos.id];
      if (existing) {
        existing.setLatLng([fos.lat, fos.lng]);
        existing.setStyle({ color, fillColor: color });
      } else {
        const marker = L.circleMarker([fos.lat, fos.lng], {
          radius: 9,
          color,
          fillColor: color,
          fillOpacity: 0.85,
          weight: 2,
        })
          .bindPopup(
            `<strong>${fos.name}</strong><br/>${fos.zone} (${fos.status})<br/>Collected: ${formatCurrency(fos.collectedToday)}`,
          )
          .addTo(map);
        markersRef.current[fos.id] = marker;
      }
    });
  }, [officers, activeTab]);

  const focusOfficer = (fos: FosOfficer) => {
    setSelectedId(fos.id);
    mapRef.current?.setView([fos.lat, fos.lng], 13, { animate: true });
    markersRef.current[fos.id]?.openPopup();
  };

  const hasCartoKey = Boolean(import.meta.env.VITE_CARTO_API_KEY);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Field Work & Live FOS Tracking"
        breadcrumbs={['Operations', 'Field Work']}
        onRefresh={() => void load()}
        refreshing={loading}
      />

      {/* Role-scoped Tabs */}
      <div role="tablist" aria-label="Field Work views" className="flex flex-wrap gap-2 border-b border-border pb-2">
        {isAgencyOrSuperAdmin ? (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'feedback'}
              onClick={() => setActiveTab('feedback')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === 'feedback' ? 'bg-primary text-white' : 'bg-bg-surface text-text-secondary hover:bg-bg-muted'
              }`}
            >
              Feedback
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tracking'}
              onClick={() => setActiveTab('tracking')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === 'tracking' ? 'bg-primary text-white' : 'bg-bg-surface text-text-secondary hover:bg-bg-muted'
              }`}
            >
              Live Tracking
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              onClick={() => setActiveTab('timeline')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === 'timeline' ? 'bg-primary text-white' : 'bg-bg-surface text-text-secondary hover:bg-bg-muted'
              }`}
            >
              Customer Timeline
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'submit'}
              onClick={() => setActiveTab('submit')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === 'submit' ? 'bg-primary text-white' : 'bg-bg-surface text-text-secondary hover:bg-bg-muted'
              }`}
            >
              Submit Visit Feedback
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tracking'}
              onClick={() => setActiveTab('tracking')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === 'tracking' ? 'bg-primary text-white' : 'bg-bg-surface text-text-secondary hover:bg-bg-muted'
              }`}
            >
              Live Tracking
            </button>
          </>
        )}
      </div>

      {activeTab === 'feedback' && isAgencyOrSuperAdmin && (
        <FeedbackTab
          onOpenCustomerTimeline={(cid) => {
            setTimelineCustomerId(cid);
            setActiveTab('timeline');
          }}
        />
      )}

      {activeTab === 'timeline' && isAgencyOrSuperAdmin && (
        <>
          <CustomerTimeline
            customerId={timelineCustomerId}
            onSelectVisit={(vid) => setTimelineVisitId(vid)}
          />
          <FeedbackDetailDrawer
            visitId={timelineVisitId}
            onClose={() => setTimelineVisitId(null)}
          />
        </>
      )}

      {activeTab === 'submit' && !isAgencyOrSuperAdmin && (
        <FieldVisitForm />
      )}

      {activeTab === 'tracking' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-3">
            {loading && officers.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)
            ) : officers.length === 0 ? (
              <Card className="p-5">
                <EmptyState
                  title="No active FOS officers tracked"
                  description="Officers appear here once they log in and share location during field work today."
                />
              </Card>
            ) : (
              officers.map((fos) => (
                <Card
                  key={fos.id}
                  className={`cursor-pointer p-4 transition-all hover:border-primary ${
                    selectedId === fos.id ? 'border-primary ring-2 ring-primary/20' : ''
                  }`}
                  onClick={() => focusOfficer(fos)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-text">{fos.name}</h3>
                      <p className="flex items-center gap-1 text-xs text-text-muted">
                        <MapPin className="h-3.5 w-3.5" />
                        {fos.zone}
                      </p>
                    </div>
                    <Badge
                      variant={
                        fos.status === 'At Customer'
                          ? 'success'
                          : fos.status === 'On Route'
                            ? 'primary'
                            : 'warning'
                      }
                    >
                      {fos.status}
                    </Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-2.5 text-xs">
                    <div>
                      <p className="text-text-muted">Visits</p>
                      <p className="font-semibold">
                        {fos.visitedToday}/{fos.assignedAccounts}
                      </p>
                    </div>
                    <div>
                      <p className="text-text-muted">Collected</p>
                      <p className="font-semibold text-success">{formatCurrency(fos.collectedToday)}</p>
                    </div>
                    <div>
                      <p className="text-text-muted">Battery</p>
                      <p className="flex items-center gap-1 font-semibold">
                        <Battery className="h-3.5 w-3.5" />
                        {fos.batteryPct}%
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-text-muted">
                    <span className="flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {fos.phone}
                    </span>
                    <span>Ping {formatTimeAgo(fos.lastPing)}</span>
                  </div>
                  <div className="mt-2.5 flex justify-end border-t border-border/60 pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDrawerFosId(fos.id);
                      }}
                    >
                      View Assigned Accounts
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>

          <Card className="overflow-hidden p-0 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-text">Live Officer GPS Map</h2>
                <p className="text-xs text-text-muted">
                  Click an officer card or map marker to inspect live route position
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-border bg-bg p-0.5 text-[11px]">
                  {(
                    [
                      { key: 'osm' as const, label: 'OpenStreetMap' },
                      { key: 'satellite' as const, label: 'Satellite' },
                      ...(hasCartoKey ? [{ key: 'carto' as const, label: 'Carto' }] : []),
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setMapStyle(opt.key)}
                      className={`rounded-md px-2 py-1 font-medium transition-colors ${
                        mapStyle === opt.key
                          ? 'bg-primary text-white shadow-xs'
                          : 'text-text-muted hover:text-text'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <Badge variant="info">Live WebSocket</Badge>
              </div>
            </div>
            <div ref={mapContainerRef} className="h-[520px] w-full" />
          </Card>

          <FosDetailDrawer
            fosId={drawerFosId}
            onClose={() => setDrawerFosId(null)}
            onSelectAccount={(accId) => setSelectedAccountId(accId)}
          />
          <AccountDetailDrawer
            accountIdOrNumber={selectedAccountId}
            onClose={() => setSelectedAccountId(null)}
            onMutated={() => void load()}
          />
        </div>
      )}
    </div>
  );
}
