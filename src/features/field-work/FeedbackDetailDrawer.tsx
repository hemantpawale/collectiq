import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { AlertTriangle, Download, Eye, MapPin, ZoomIn, ZoomOut, X } from 'lucide-react';
import { Badge, Button, Drawer, Skeleton } from '@/components/ui/Primitives';
import { apiFetch, API_BASE } from '@/services/api';
import { FieldVisitDetail } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { FIELD_STATUS_META, getMapTileConfig } from './fieldStatusMeta';

export function PhotoLightbox({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Field visit photo viewer"
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-slate-950/85 p-4"
    >
      <div className="mb-3 flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out">
          <ZoomOut className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setZoom((z) => Math.min(3, z + 0.25))} aria-label="Zoom in">
          <ZoomIn className="h-4 w-4" />
        </Button>
        <a
          href={src}
          download="field-visit-photo.jpg"
          className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white"
        >
          <Download className="h-3.5 w-3.5" /> Download
        </a>
        <Button size="sm" variant="outline" onClick={onClose} aria-label="Close photo viewer">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="max-h-[82vh] max-w-[92vw] overflow-auto rounded-xl bg-black/40 p-2">
        <img
          src={src}
          alt={alt}
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          className="max-h-[76vh] rounded-lg object-contain transition-transform"
        />
      </div>
    </div>
  );
}

export function FeedbackDetailDrawer({
  visitId,
  onClose,
  onOpenCustomerTimeline,
}: {
  visitId: string | null;
  onClose: () => void;
  onOpenCustomerTimeline?: (customerId: string) => void;
}) {
  const [detail, setDetail] = useState<FieldVisitDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const miniMapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    setRevealedPhone(null);
    try {
      const res = await apiFetch<{ visit: FieldVisitDetail }>(`/agency/field-visits/${id}`);
      setDetail(res.visit);
    } catch {
      setError('Unable to load field visit details. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!visitId) {
      setDetail(null);
      return;
    }
    void loadDetail(visitId);
  }, [visitId]);

  useEffect(() => {
    if (!detail || typeof detail.latitude !== 'number' || typeof detail.longitude !== 'number') return;
    if (!miniMapRef.current) return;
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }
    const map = L.map(miniMapRef.current, { zoomControl: true }).setView(
      [detail.latitude, detail.longitude],
      14,
    );
    const tile = getMapTileConfig('osm');
    L.tileLayer(tile.url, { attribution: tile.attribution, maxZoom: 19 }).addTo(map);
    L.circleMarker([detail.latitude, detail.longitude], {
      radius: 8,
      color: '#0f766e',
      fillColor: '#14b8a6',
      fillOpacity: 0.9,
      weight: 2,
    })
      .bindPopup(`${detail.customerName}<br/>${detail.employeeName}`)
      .addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [detail]);

  const revealPhone = async () => {
    if (!detail) return;
    try {
      const res = await apiFetch<{ phone: string }>(`/agency/field-visits/${detail.id}/reveal-phone`, {
        method: 'POST',
      });
      setRevealedPhone(res.phone);
    } catch {
      // ignore
    }
  };

  const fullPhotoUrl = detail?.photoUrl
    ? `${API_BASE.replace(/\/api$/, '')}${detail.photoUrl}`
    : null;

  return (
    <>
      <Drawer
        open={Boolean(visitId)}
        onClose={onClose}
        title={detail ? `${detail.customerName} (${detail.accountNumber})` : 'Field Visit Detail'}
      >
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-xs text-danger-fg">
            <p>{error}</p>
            {visitId && (
              <Button size="sm" variant="outline" className="mt-2" onClick={() => void loadDetail(visitId)}>
                Retry
              </Button>
            )}
          </div>
        ) : detail ? (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-bg-muted/30 p-3">
              <div>
                <p className="font-semibold text-text">
                  Visited by {detail.employeeName}
                </p>
                <p className="font-mono text-[11px] text-text-muted">
                  {new Date(detail.visitedAt).toLocaleString()}
                </p>
              </div>
              <Badge variant={FIELD_STATUS_META[detail.customerStatus]?.variant || 'neutral'}>
                {FIELD_STATUS_META[detail.customerStatus]?.label || detail.customerStatus}
              </Badge>
            </div>

            {/* Customer Snapshot */}
            <div className="rounded-xl border border-border p-3 space-y-2">
              <h4 className="font-semibold text-text">Customer Details at Visit</h4>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-text-muted">Account No:</span>{' '}
                  <strong className="font-mono">{detail.customerSnapshot.accountNumber}</strong>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-text-muted">Phone:</span>{' '}
                  <strong className="font-mono">{revealedPhone || detail.customerSnapshot.phone}</strong>
                  {!revealedPhone && (
                    <button
                      type="button"
                      onClick={() => void revealPhone()}
                      className="inline-flex items-center gap-0.5 text-primary underline"
                      aria-label="Reveal full phone number"
                    >
                      <Eye className="h-3 w-3" /> Reveal
                    </button>
                  )}
                </div>
                <div>
                  <span className="text-text-muted">Campaign:</span>{' '}
                  <strong>{detail.campaignName || '—'}</strong>
                </div>
                <div>
                  <span className="text-text-muted">Overdue:</span>{' '}
                  <strong>{formatCurrency(detail.customerSnapshot.overdueAmount || 0)}</strong>
                </div>
                <div className="col-span-2">
                  <span className="text-text-muted">Address:</span>{' '}
                  <span>
                    {[detail.customerSnapshot.address, detail.customerSnapshot.city, detail.customerSnapshot.state]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Changes made by FOS */}
            <div className="rounded-xl border border-border p-3 space-y-2">
              <h4 className="font-semibold text-text">Changes Made by FOS</h4>
              {detail.detailUpdates.length === 0 ? (
                <p className="text-text-muted">No customer detail fields were modified during this visit.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="py-1.5 pr-2">Field</th>
                        <th className="py-1.5 pr-2">Before</th>
                        <th className="py-1.5">After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detail.detailUpdates.map((u) => (
                        <tr key={u.id} className="bg-amber-50/40">
                          <td className="py-1.5 pr-2 font-semibold">{u.fieldName}</td>
                          <td className="py-1.5 pr-2 text-text-muted line-through">{u.oldValue || '—'}</td>
                          <td className="py-1.5 font-medium text-emerald-700">{u.newValue || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Feedback & PTP */}
            <div className="rounded-xl border border-border p-3 space-y-2">
              <h4 className="font-semibold text-text">Feedback</h4>
              <p className="whitespace-pre-wrap text-text-secondary">{detail.feedbackNotes}</p>
              {detail.customerStatus === 'PROMISE_TO_PAY' && (
                <div className="mt-2 flex flex-wrap gap-4 rounded-lg bg-primary-soft/60 px-3 py-2 text-[11px] text-primary">
                  <span>PTP Date: <strong>{detail.ptpDate || '—'}</strong></span>
                  <span>PTP Amount: <strong>{detail.ptpAmount ? formatCurrency(detail.ptpAmount) : '—'}</strong></span>
                </div>
              )}
            </div>

            {/* Photo */}
            <div className="rounded-xl border border-border p-3 space-y-2">
              <h4 className="font-semibold text-text">Visit Photo</h4>
              {fullPhotoUrl ? (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="group relative block overflow-hidden rounded-lg border border-border"
                  aria-label="Open field visit photo in lightbox"
                >
                  <img
                    src={fullPhotoUrl}
                    alt={`Field visit photo for ${detail.customerName}`}
                    loading="lazy"
                    className="h-44 w-full max-w-xs object-cover transition group-hover:scale-105"
                  />
                </button>
              ) : (
                <p className="text-text-muted">No photo provided by the FOS for this visit.</p>
              )}
            </div>

            {/* Location Map */}
            <div className="rounded-xl border border-border p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 font-semibold text-text">
                  <MapPin className="h-3.5 w-3.5 text-primary" /> Location
                </h4>
                {detail.distanceAlert && detail.distanceFromCustomerM !== null && (
                  <Badge variant="warning">
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    {detail.distanceFromCustomerM}m from customer address (&gt;500m)
                  </Badge>
                )}
              </div>
              {typeof detail.latitude === 'number' && typeof detail.longitude === 'number' ? (
                <>
                  <p className="font-mono text-[11px] text-text-muted">
                    {detail.latitude.toFixed(5)}, {detail.longitude.toFixed(5)}
                    {detail.accuracyM ? ` (±${Math.round(detail.accuracyM)}m)` : ''}
                  </p>
                  <div ref={miniMapRef} className="h-44 w-full rounded-lg border border-border" />
                </>
              ) : (
                <p className="text-text-muted">Location unavailable for this visit.</p>
              )}
            </div>

            {/* Visit History */}
            <div className="rounded-xl border border-border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-text">Customer Visit History ({detail.history.length})</h4>
                {onOpenCustomerTimeline && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onOpenCustomerTimeline(detail.customerId);
                    }}
                  >
                    Full Timeline
                  </Button>
                )}
              </div>
              <div className="space-y-2">
                {detail.history.slice(0, 5).map((h) => (
                  <div key={h.id} className="flex items-center justify-between rounded-lg bg-bg-muted/30 px-2.5 py-1.5 text-[11px]">
                    <div>
                      <p className="font-medium text-text">{h.employeeName}</p>
                      <p className="text-text-muted">{h.feedbackPreview}</p>
                    </div>
                    <div className="text-right">
                      <Badge variant={FIELD_STATUS_META[h.customerStatus]?.variant || 'neutral'}>
                        {FIELD_STATUS_META[h.customerStatus]?.label || h.customerStatus}
                      </Badge>
                      <p className="mt-0.5 font-mono text-[10px] text-text-muted">{h.visitedAt.slice(0, 10)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>

      {lightboxOpen && fullPhotoUrl && detail && (
        <PhotoLightbox
          src={fullPhotoUrl}
          alt={`Visit photo for ${detail.customerName}`}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}
