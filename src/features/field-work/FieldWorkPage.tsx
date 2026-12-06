import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Battery, MapPin, Phone } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { FosDetailDrawer } from '@/components/drawers/FosDetailDrawer';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import { FosOfficer } from '@/types';
import { formatCurrency, formatTimeAgo } from '@/lib/utils';

type MapStyleKey = 'voyager' | 'light' | 'satellite';

const MAP_TILE_STYLES: Record<MapStyleKey, { label: string; url: string; attribution: string; subdomains?: string }> = {
  voyager: {
    label: 'Modern Street',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: 'abcd',
  },
  light: {
    label: 'Minimal Light',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: 'abcd',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
};

export function FieldWorkPage() {
  const [officers, setOfficers] = useState<FosOfficer[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerFosId, setDrawerFosId] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>('voyager');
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
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, { zoomControl: true }).setView([18.5204, 73.8567], 11);
    const initial = MAP_TILE_STYLES.voyager;
    tileLayerRef.current = L.tileLayer(initial.url, {
      attribution: initial.attribution,
      ...(initial.subdomains ? { subdomains: initial.subdomains } : {}),
      maxZoom: 20,
    }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersRef.current = {};
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = MAP_TILE_STYLES[mapStyle];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
      maxZoom: 20,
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
  }, [officers]);

  const focusOfficer = (fos: FosOfficer) => {
    setSelectedId(fos.id);
    mapRef.current?.setView([fos.lat, fos.lng], 13, { animate: true });
    markersRef.current[fos.id]?.openPopup();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Field Work & Live FOS Tracking"
        breadcrumbs={['Operations', 'Field Work']}
        onRefresh={() => void load()}
        refreshing={loading}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-3">
          {loading && officers.length === 0 ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)
          ) : officers.length === 0 ? (
            <Card className="p-5">
              <EmptyState
                title="No active FOS officers tracked"
                description="Field officers assigned to agency accounts will appear on this live map and route list."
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
                      <p className="font-semibold text-success-fg">
                        {formatCurrency(fos.collectedToday)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-text-muted">Ping</p>
                      <p className="font-medium">{formatTimeAgo(fos.lastPing)}</p>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-text-muted">
                    <span className="flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {fos.phone}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="flex items-center gap-1">
                        <Battery className="h-3 w-3" /> {fos.batteryPct}%
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDrawerFosId(fos.id);
                        }}
                      >
                        Details
                      </Button>
                    </div>
                  </div>
                </Card>
              ))
          )}
        </div>

        <Card data-tour="field-work-map" className="relative overflow-hidden p-2 lg:col-span-2">
          <div className="absolute right-4 top-4 z-[400] flex items-center gap-1 rounded-xl border border-border bg-bg-surface/95 p-1 shadow-sm backdrop-blur-xs">
            {(Object.keys(MAP_TILE_STYLES) as MapStyleKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setMapStyle(key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  mapStyle === key
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-secondary hover:bg-bg-muted hover:text-text'
                }`}
              >
                {MAP_TILE_STYLES[key].label}
              </button>
            ))}
          </div>
          <div
            ref={mapContainerRef}
            aria-label="Live Field Officer Map"
            className="h-[480px] w-full rounded-xl"
          />
        </Card>
      </div>

      <FosDetailDrawer
        fosId={drawerFosId}
        onClose={() => setDrawerFosId(null)}
        onSelectAccount={(accNum) => {
          setDrawerFosId(null);
          setSelectedAccountId(accNum);
        }}
      />

      <AccountDetailDrawer
        accountIdOrNumber={selectedAccountId}
        onClose={() => setSelectedAccountId(null)}
        onMutated={() => void load()}
      />
    </div>
  );
}
