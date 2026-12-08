import { useCallback, useEffect, useState } from 'react';
import { Camera, CheckCircle2, MapPin, Trash2, WifiOff } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch, API_BASE } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { CustomerFieldStatus } from '@/types';
import { FIELD_STATUS_OPTIONS } from './fieldStatusMeta';

interface AssignedAllocationOption {
  id: string;
  accountNumber: string;
  customerName: string;
  phone: string;
  altPhone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  bucket: string;
  dpd: number;
  overdueAmount: number;
  campaign: string;
}

const DRAFT_STORAGE_KEY = 'solvance-field-visit-offline-queue';

async function compressImageToMaxEdge(file: File, maxEdge = 1600): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  // Drawing to canvas strips EXIF GPS automatically and outputs clean JPEG/WebP/PNG
  const targetType = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  return await new Promise<Blob>((resolve) => {
    canvas.toBlob((b) => resolve(b || file), targetType, 0.85);
  });
}

export function FieldVisitForm({ onSubmitted }: { onSubmitted?: () => void }) {
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);

  const [allocations, setAllocations] = useState<AssignedAllocationOption[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [status, setStatus] = useState<CustomerFieldStatus>('CONTACTED');
  const [notes, setNotes] = useState('');
  const [ptpDate, setPtpDate] = useState('');
  const [ptpAmount, setPtpAmount] = useState('');

  // Editable customer fields
  const [editFields, setEditFields] = useState({
    customerName: '',
    phone: '',
    altPhone: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
  });
  const [origFields, setOrigFields] = useState(editFields);

  // Photo state
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoUploadId, setPhotoUploadId] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Location state
  const [coords, setCoords] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [locUnavailable, setLocUnavailable] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);

  const loadAllocations = useCallback(async () => {
    try {
      const res = await apiFetch<{ allocations: AssignedAllocationOption[] }>('/field-visits/my-allocations');
      setAllocations(res.allocations);
      if (res.allocations.length > 0 && !customerId) {
        const first = res.allocations[0];
        setCustomerId(first.id);
        const init = {
          customerName: first.customerName,
          phone: first.phone,
          altPhone: first.altPhone || '',
          address: first.address || '',
          city: first.city || '',
          state: first.state || '',
          pincode: first.pincode || '',
        };
        setOrigFields(init);
        setEditFields(init);
      }
    } catch {
      // ignore offline
    }
  }, [customerId]);

  useEffect(() => {
    void loadAllocations();
  }, [loadAllocations]);

  // Request GPS location
  const captureLocation = () => {
    if (!navigator.geolocation) {
      setLocUnavailable(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setLocUnavailable(false);
      },
      () => {
        setLocUnavailable(true);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  useEffect(() => {
    captureLocation();
  }, []);

  // Offline queue sync when back online
  const syncOfflineDrafts = useCallback(async () => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const queue = JSON.parse(raw) as Record<string, unknown>[];
      setOfflineCount(queue.length);
      if (!navigator.onLine || queue.length === 0) return;

      const remaining: Record<string, unknown>[] = [];
      for (const payload of queue) {
        try {
          await apiFetch('/field-visits', { method: 'POST', body: JSON.stringify(payload) });
        } catch {
          remaining.push(payload);
        }
      }
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(remaining));
      setOfflineCount(remaining.length);
      if (queue.length > remaining.length) {
        addToast({ title: 'Synced offline field visits', variant: 'success' });
      }
    } catch {
      // ignore
    }
  }, [addToast]);

  useEffect(() => {
    void syncOfflineDrafts();
    window.addEventListener('online', syncOfflineDrafts);
    return () => window.removeEventListener('online', syncOfflineDrafts);
  }, [syncOfflineDrafts]);

  const onSelectCustomer = (id: string) => {
    setCustomerId(id);
    const found = allocations.find((a) => a.id === id);
    if (found) {
      const init = {
        customerName: found.customerName,
        phone: found.phone,
        altPhone: found.altPhone || '',
        address: found.address || '',
        city: found.city || '',
        state: found.state || '',
        pincode: found.pincode || '',
      };
      setOrigFields(init);
      setEditFields(init);
    }
  };

  const handlePhotoSelect = async (file: File) => {
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
      addToast({ title: 'Only JPEG, PNG, or WebP photos are allowed', variant: 'error' });
      return;
    }
    setUploadingPhoto(true);
    setPhotoFailed(false);
    try {
      const compressed = await compressImageToMaxEdge(file, 1600);
      if (compressed.size > 5 * 1024 * 1024) {
        addToast({ title: 'Photo exceeds 5 MB even after compression', variant: 'error' });
        setUploadingPhoto(false);
        return;
      }
      setPhotoPreview(URL.createObjectURL(compressed));
      const slot = await apiFetch<{ uploadId: string; uploadUrl: string }>('/field-visits/photos/upload-url', {
        method: 'POST',
        body: JSON.stringify({ mimeType: compressed.type || 'image/jpeg', sizeBytes: compressed.size }),
      });
      const putRes = await fetch(`${API_BASE.replace(/\/api$/, '')}${slot.uploadUrl}`, {
        method: 'PUT',
        headers: {
          'Content-Type': compressed.type || 'image/jpeg',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: compressed,
      });
      if (!putRes.ok) throw new Error('Photo upload failed');
      setPhotoUploadId(slot.uploadId);
    } catch {
      setPhotoFailed(true);
      setPhotoUploadId(null);
      addToast({ title: 'Photo upload failed — you can still submit without photo or retry', variant: 'warning' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      addToast({ title: 'Select an allocated customer first', variant: 'warning' });
      return;
    }
    if (notes.trim().length < 10) {
      addToast({ title: 'Feedback notes must be at least 10 characters', variant: 'error' });
      return;
    }

    const updates = (Object.keys(editFields) as (keyof typeof editFields)[])
      .filter((k) => editFields[k].trim() !== origFields[k].trim())
      .map((k) => ({ field_name: k, new_value: editFields[k].trim() }));

    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `fv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload = {
      customer_id: customerId,
      visited_at: new Date().toISOString(),
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      accuracy_m: coords?.accuracy ?? null,
      location_unavailable: locUnavailable || !coords,
      customer_status: status,
      feedback_notes: notes.trim(),
      ptp_date: status === 'PROMISE_TO_PAY' ? ptpDate || null : null,
      ptp_amount: status === 'PROMISE_TO_PAY' && ptpAmount ? Number(ptpAmount) : null,
      photo_upload_id: photoUploadId,
      customer_detail_updates: updates,
      idempotency_key: idempotencyKey,
    };

    setSubmitting(true);
    try {
      if (!navigator.onLine) {
        throw new Error('offline');
      }
      await apiFetch('/field-visits', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSubmittedOk(true);
      addToast({ title: 'Field visit feedback submitted', variant: 'success' });
      onSubmitted?.();
    } catch (err) {
      if (!navigator.onLine || (err instanceof Error && err.message === 'offline')) {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        const queue = raw ? (JSON.parse(raw) as Record<string, unknown>[]) : [];
        queue.push(payload);
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(queue));
        setOfflineCount(queue.length);
        setSubmittedOk(true);
        addToast({ title: 'Saved offline — will auto-sync when online', variant: 'warning' });
      } else {
        addToast({ title: err instanceof Error ? err.message : 'Submission failed', variant: 'error' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedOk) {
    return (
      <Card className="mx-auto max-w-xl space-y-3 p-6 text-center text-xs">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
        <h3 className="text-base font-bold text-text">Field Visit Feedback Recorded</h3>
        <p className="text-text-muted">Your visit status, notes, and updates have been saved.</p>
        <Button
          onClick={() => {
            setSubmittedOk(false);
            setNotes('');
            setPtpDate('');
            setPtpAmount('');
            setPhotoPreview(null);
            setPhotoUploadId(null);
          }}
        >
          Add another visit
        </Button>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-2xl p-5 text-xs">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="text-base font-bold text-text">Submit Field Visit Feedback</h2>
            <p className="text-[11px] text-text-muted">
              Privacy notice: EXIF GPS metadata is stripped from photos; visit coordinates are stored separately.
            </p>
          </div>
          {offlineCount > 0 && (
            <Badge variant="warning">
              <WifiOff className="mr-1 h-3 w-3" /> {offlineCount} offline queued
            </Badge>
          )}
        </div>

        <div>
          <label className="mb-1 block font-medium" htmlFor="fv-form-cust">Allocated Customer *</label>
          <select
            id="fv-form-cust"
            required
            value={customerId}
            onChange={(e) => onSelectCustomer(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-bg-surface px-3"
          >
            {allocations.length === 0 && <option value="">No allocated accounts available</option>}
            {allocations.map((a) => (
              <option key={a.id} value={a.id}>
                {a.customerName} — {a.accountNumber} ({a.campaign || 'General'})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium" htmlFor="fv-form-status">Customer Status *</label>
            <select
              id="fv-form-status"
              required
              value={status}
              onChange={(e) => setStatus(e.target.value as CustomerFieldStatus)}
              className="h-10 w-full rounded-lg border border-border bg-bg-surface px-3"
            >
              {FIELD_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <div className="flex h-10 w-full items-center justify-between rounded-lg border border-border bg-bg-muted/30 px-3">
              <span className="flex items-center gap-1.5 text-[11px] text-text-muted">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                {coords ? `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}` : 'Location unavailable'}
              </span>
              <button type="button" onClick={captureLocation} className="text-[11px] font-medium text-primary underline">
                Refresh GPS
              </button>
            </div>
          </div>
        </div>

        {status === 'PROMISE_TO_PAY' && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-primary/25 bg-primary-soft/30 p-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium" htmlFor="fv-ptp-date">PTP Date (Future) *</label>
              <input
                id="fv-ptp-date"
                type="date"
                required
                value={ptpDate}
                onChange={(e) => setPtpDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium" htmlFor="fv-ptp-amt">PTP Amount (₹)</label>
              <input
                id="fv-ptp-amt"
                type="number"
                min={0}
                value={ptpAmount}
                onChange={(e) => setPtpAmount(e.target.value)}
                placeholder="e.g., 15000"
                className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
              />
            </div>
          </div>
        )}

        {/* Editable Customer Fields */}
        <div className="space-y-2 rounded-xl border border-border p-3">
          <p className="font-semibold text-text">Update Customer Details (Optional)</p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(
              [
                ['customerName', 'Customer Name'],
                ['phone', 'Contact Number'],
                ['altPhone', 'Alternate Contact'],
                ['address', 'Address'],
                ['city', 'City'],
                ['pincode', 'Pincode'],
              ] as const
            ).map(([key, label]) => {
              const changed = editFields[key].trim() !== origFields[key].trim();
              return (
                <div key={key}>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[11px] text-text-muted">{label}</label>
                    {changed && <Badge variant="warning">Changed</Badge>}
                  </div>
                  <input
                    value={editFields[key]}
                    onChange={(e) => setEditFields((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="font-medium" htmlFor="fv-notes">Feedback Notes * (min 10 chars)</label>
            <span className="font-mono text-[11px] text-text-muted">{notes.length} / 2000</span>
          </div>
          <textarea
            id="fv-notes"
            required
            minLength={10}
            maxLength={2000}
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Describe customer interaction, residence verification, or payment commitment..."
            className="w-full rounded-lg border border-border bg-bg-surface p-2.5"
          />
        </div>

        {/* Optional Photo */}
        <div className="space-y-2 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Camera className="h-3.5 w-3.5 text-primary" /> Visit Photo (Optional, max 5 MB)
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePhotoSelect(f);
              }}
              className="text-[11px] file:mr-2 file:rounded-lg file:border-0 file:bg-primary-soft file:px-2.5 file:py-1 file:font-medium file:text-primary"
            />
          </div>
          {uploadingPhoto && <p className="text-text-muted">Compressing &amp; uploading photo...</p>}
          {photoFailed && <p className="text-amber-700">Photo upload failed; you can still submit without a photo.</p>}
          {photoPreview && (
            <div className="flex items-center gap-3">
              <img src={photoPreview} alt="Visit preview" className="h-16 w-16 rounded-lg object-cover border border-border" />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => { setPhotoPreview(null); setPhotoUploadId(null); setPhotoFailed(false); }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove Photo
              </Button>
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={submitting || uploadingPhoto || !customerId}>
            {submitting ? 'Submitting...' : 'Submit Field Visit Feedback'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
