import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Drawer, EmptyState, FloatingInput, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { ModuleItem } from '@/types';

interface ModulePageProps {
  moduleKey: string;
  title: string;
  group: string;
}

export function ModulePage({ moduleKey, title, group }: ModulePageProps) {
  const addToast = useUIStore((s) => s.addToast);
  const [items, setItems] = useState<ModuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ModuleItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Operations');
  const [owner, setOwner] = useState('Aarav Mehta');
  const [description, setDescription] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: ModuleItem[] }>(`/modules/${moduleKey}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCreating(false);
    setSelected(null);
    void load();
  }, [moduleKey]);

  const toggleStatus = async (item: ModuleItem) => {
    const next = item.status === 'Active' ? 'Paused' : 'Active';
    const res = await apiFetch<{ item: ModuleItem }>(`/modules/${moduleKey}/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    setItems((prev) => prev.map((i) => (i.id === item.id ? res.item : i)));
    if (selected?.id === item.id) setSelected(res.item);
    addToast({ title: `${item.name} set to ${next}`, variant: 'success' });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      addToast({ title: 'Enter a title', variant: 'error' });
      return;
    }
    try {
      const res = await apiFetch<{ item: ModuleItem }>(`/modules/${moduleKey}`, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          category: category.trim() || 'Operations',
          owner: owner.trim() || 'Super Admin',
          description: description.trim() || `${name.trim()} rule`,
        }),
      });
      setItems((prev) => [res.item, ...prev]);
      setName('');
      setDescription('');
      setCreating(false);
      addToast({ title: `${title} item created`, variant: 'success' });
    } catch (err) {
      addToast({
        title: `Failed to save ${title}`,
        description: err instanceof Error ? err.message : 'Unable to save item',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1">
          <PageHeader
            title={title}
            breadcrumbs={[group, title]}
            onRefresh={() => void load()}
            refreshing={loading}
          />
        </div>
        <Button data-tour="module-create-btn" onClick={() => setCreating((v) => !v)}>
          <Plus className="h-4 w-4" />
          New {title}
        </Button>
      </div>

      {creating && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FloatingInput label="Title" value={name} onChange={(e) => setName(e.target.value)} required />
            <FloatingInput label="Category" value={category} onChange={(e) => setCategory(e.target.value)} required />
            <FloatingInput label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} required />
            <div className="sm:col-span-2">
              <FloatingInput label="Description" value={description} onChange={(e) => setDescription(e.target.value)} required />
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" className="flex-1">Save</Button>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full rounded-card" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card data-tour="module-list" className="p-6">
          <EmptyState
            title={`No ${title} configurations yet`}
            description={`Click "New ${title}" above to create and activate your first rule or workflow.`}
            action={
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" /> New {title}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-medium text-primary">{item.category}</span>
                  <Badge
                    variant={
                      item.status === 'Active'
                        ? 'success'
                        : item.status === 'Paused'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {item.status}
                  </Badge>
                </div>
                <h2 className="mt-2 text-base font-semibold text-text">{item.name}</h2>
                <p className="mt-1 text-xs text-text-secondary">{item.description}</p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs">
                <div>
                  <p className="text-text-muted">{item.metricLabel}</p>
                  <p className="font-bold text-text">{item.metricValue}</p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSelected(item)}>
                    Details
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => void toggleStatus(item)}>
                    {item.status === 'Active' ? 'Pause' : 'Activate'}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.name || ''}>
        {selected && (
          <div className="space-y-4 text-sm">
            <p className="text-text-secondary">{selected.description}</p>
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-bg p-4 text-xs">
              <div>
                <p className="text-text-muted">Owner</p>
                <p className="font-semibold">{selected.owner}</p>
              </div>
              <div>
                <p className="text-text-muted">Status</p>
                <Badge variant={selected.status === 'Active' ? 'success' : 'warning'}>
                  {selected.status}
                </Badge>
              </div>
              <div>
                <p className="text-text-muted">{selected.metricLabel}</p>
                <p className="font-semibold">{selected.metricValue}</p>
              </div>
              <div>
                <p className="text-text-muted">Updated</p>
                <p className="font-semibold">{selected.updatedAt}</p>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
