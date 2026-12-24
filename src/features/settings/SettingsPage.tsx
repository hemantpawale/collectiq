import { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, Card, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { AgencySettingsConfig, VisibilityMode } from '@/types';

export function SettingsPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<AgencySettingsConfig | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ settings: AgencySettingsConfig }>('/settings/agency');
      setSettings(res.settings);
    } catch (err) {
      addToast({ title: 'Failed to load settings', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: AgencySettingsConfig }>('/settings/agency', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      addToast({ title: 'Agency settings saved', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Save failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return <Skeleton className="h-64 w-full" />;
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Agency Settings" breadcrumbs={['System', 'Settings']} />
      <Card className="p-5">
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-text-muted">Agency Timezone</label>
              <select
                value={settings.timezone}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">Import Duplicate Policy</label>
              <select
                value={settings.importDuplicatePolicy}
                onChange={(e) =>
                  setSettings({ ...settings, importDuplicatePolicy: e.target.value as 'skip' | 'update' | 'reject' })
                }
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
              >
                <option value="skip">Skip Duplicates (Default)</option>
                <option value="update">Update Existing</option>
                <option value="reject">Reject File</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">Callback Advance Reminder (min)</label>
              <input
                type="number"
                min={1}
                max={120}
                value={settings.callbackAdvanceReminderMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, callbackAdvanceReminderMinutes: Number(e.target.value) })
                }
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">Default Employee Masking — Mobile</label>
              <select
                value={settings.defaultMasking.mobile}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultMasking: { ...settings.defaultMasking, mobile: e.target.value as VisibilityMode },
                  })
                }
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
              >
                <option value="mask">Masked</option>
                <option value="hide">Hidden</option>
                <option value="show">Visible</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">Default Employee Masking — Account #</label>
              <select
                value={settings.defaultMasking.accountNumber}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultMasking: { ...settings.defaultMasking, accountNumber: e.target.value as VisibilityMode },
                  })
                }
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
              >
                <option value="mask">Masked</option>
                <option value="hide">Hidden</option>
                <option value="show">Visible</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-text-muted">Auto Dial Inter-Call Delay (sec)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={settings.autoDialDelaySec}
                onChange={(e) => setSettings({ ...settings, autoDialDelaySec: Number(e.target.value) })}
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-text">
            <input
              type="checkbox"
              checked={settings.requireNotesOnFeedback}
              onChange={(e) => setSettings({ ...settings, requireNotesOnFeedback: e.target.checked })}
            />
            Require remarks/notes when employees submit task feedback
          </label>

          <Button type="submit" size="sm" disabled={saving}>
            <Save className="h-3.5 w-3.5" /> Save Settings
          </Button>
        </form>
      </Card>
    </div>
  );
}
