import { useEffect, useState } from 'react';
import { Columns3, List, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog, FloatingInput } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { TaskItem } from '@/types';
import { cn } from '@/lib/utils';

const COLUMNS: { id: TaskItem['column']; label: string }[] = [
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'review', label: 'Review' },
  { id: 'done', label: 'Done' },
];

export function TasksPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState('Rohan Verma');
  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);

  const load = async () => {
    const res = await apiFetch<{ tasks: TaskItem[] }>('/tasks');
    setTasks(res.tasks);
  };

  useEffect(() => {
    void load();
  }, []);

  const moveTask = async (taskId: string, column: TaskItem['column']) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, column } : t)));
    await apiFetch(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ column }),
    });
    addToast({ title: 'Task moved', variant: 'success' });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const titleTrimmed = newTitle.trim();
    if (!titleTrimmed) {
      addToast({ title: 'Enter a task title', variant: 'error' });
      return;
    }
    try {
      const res = await apiFetch<{ task: TaskItem }>('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: titleTrimmed,
          assignee: newAssignee.trim() || 'Super Admin',
          priority: 'High',
        }),
      });
      setTasks((prev) => [res.task, ...prev]);
      setNewTitle('');
      addToast({ title: 'Task created', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to create task',
        description: err instanceof Error ? err.message : 'Unable to save task',
        variant: 'error',
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await apiFetch(`/tasks/${deleteTarget.id}`, { method: 'DELETE' });
    setTasks((prev) => prev.filter((t) => t.id !== deleteTarget.id));
    setDeleteTarget(null);
    addToast({ title: 'Task deleted', variant: 'success' });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Collection Tasks" breadcrumbs={['Operations', 'Tasks']} />

      <Card data-tour="tasks-create" className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <form onSubmit={handleCreate} className="flex flex-1 flex-wrap items-center gap-2">
            <div className="min-w-[220px] flex-1">
              <FloatingInput
                label="New task title"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </div>
            <input
              type="text"
              aria-label="Assignee"
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value)}
              className="min-h-[48px] rounded-control border border-border bg-bg-surface px-3 text-sm"
            />
            <Button type="submit">
              <Plus className="h-4 w-4" />
              Add Task
            </Button>
          </form>

          <div className="inline-flex rounded-xl border border-border bg-bg p-1">
            <button
              type="button"
              onClick={() => setView('kanban')}
              className={cn(
                'flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium',
                view === 'kanban' ? 'bg-primary text-primary-foreground' : 'text-text-secondary',
              )}
            >
              <Columns3 className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className={cn(
                'flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium',
                view === 'list' ? 'bg-primary text-primary-foreground' : 'text-text-secondary',
              )}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
          </div>
        </div>
      </Card>

      {view === 'kanban' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.column === col.id);
            return (
              <div
                key={col.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedId) {
                    void moveTask(draggedId, col.id);
                    setDraggedId(null);
                  }
                }}
                className="flex min-h-[420px] flex-col rounded-card border border-border bg-bg-muted/40 p-3"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <h2 className="text-sm font-semibold text-text">{col.label}</h2>
                  <Badge variant="neutral">{colTasks.length}</Badge>
                </div>
                <div className="space-y-2.5">
                  {colTasks.map((task) => (
                    <Card
                      key={task.id}
                      draggable
                      onDragStart={() => setDraggedId(task.id)}
                      className="cursor-grab p-3.5 active:cursor-grabbing"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Badge
                          variant={
                            task.priority === 'Urgent' || task.priority === 'High'
                              ? 'danger'
                              : 'info'
                          }
                        >
                          {task.priority}
                        </Badge>
                        <button
                          type="button"
                          aria-label={`Delete ${task.title}`}
                          onClick={() => setDeleteTarget(task)}
                          className="text-text-muted hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-2 text-xs font-semibold text-text">{task.title}</p>
                      <p className="mt-1 text-[11px] text-text-muted">{task.description}</p>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-text-muted">
                        <span>{task.assignee}</span>
                        <span>Due {task.dueDate}</span>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Task</th>
                  <th className="py-2.5 pr-3 font-medium">Assignee</th>
                  <th className="py-2.5 pr-3 font-medium">Priority</th>
                  <th className="py-2.5 pr-3 font-medium">Stage</th>
                  <th className="py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-3 font-medium">{t.title}</td>
                    <td className="py-3 pr-3">{t.assignee}</td>
                    <td className="py-3 pr-3">
                      <Badge variant="info">{t.priority}</Badge>
                    </td>
                    <td className="py-3 pr-3">
                      <select
                        aria-label={`Change stage for ${t.title}`}
                        value={t.column}
                        onChange={(e) => void moveTask(t.id, e.target.value as TaskItem['column'])}
                        className="rounded border border-border bg-bg-surface px-2 py-1 text-xs"
                      >
                        {COLUMNS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 text-right">
                      <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(t)}>
                        <Trash2 className="h-3.5 w-3.5 text-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete task?"
        description={`Are you sure you want to remove "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
