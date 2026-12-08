import { CustomerFieldStatus } from '@/types';

export const FIELD_STATUS_META: Record<
  CustomerFieldStatus,
  { label: string; variant: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral' }
> = {
  CONTACTED: { label: 'Contacted', variant: 'info' },
  PROMISE_TO_PAY: { label: 'Promise to Pay', variant: 'primary' },
  PARTIAL_PAYMENT_MADE: { label: 'Partial Payment Made', variant: 'warning' },
  PAID_IN_FULL: { label: 'Paid in Full', variant: 'success' },
  REFUSED: { label: 'Refused', variant: 'danger' },
  NOT_AVAILABLE: { label: 'Not Available / Locked', variant: 'neutral' },
  WRONG_ADDRESS: { label: 'Wrong Address', variant: 'warning' },
  DISPUTE: { label: 'Dispute', variant: 'danger' },
  OTHER: { label: 'Other', variant: 'neutral' },
};

export const FIELD_STATUS_OPTIONS: { value: CustomerFieldStatus; label: string }[] = (
  Object.keys(FIELD_STATUS_META) as CustomerFieldStatus[]
).map((k) => ({ value: k, label: FIELD_STATUS_META[k].label }));

export function getMapTileConfig(style: 'osm' | 'satellite' | 'carto') {
  const cartoKey = import.meta.env.VITE_CARTO_API_KEY as string | undefined;
  if (style === 'satellite') {
    return {
      label: 'Satellite',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
    };
  }
  if (style === 'carto' && cartoKey) {
    return {
      label: 'Carto Light',
      url: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?api_key=${encodeURIComponent(cartoKey)}`,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
    };
  }
  return {
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  };
}
