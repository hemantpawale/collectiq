import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { useUIStore } from '@/store/useUIStore';
import { FLAT_ROUTES } from './navConfig';

export function CommandPalette() {
  const { commandPaletteOpen, setCommandPaletteOpen } = useUIStore();
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
      if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  const filtered = FLAT_ROUTES.filter((r) =>
    r.label.toLowerCase().includes(query.toLowerCase()) ||
    r.group.toLowerCase().includes(query.toLowerCase()),
  );

  const handleSelect = (path: string) => {
    setCommandPaletteOpen(false);
    setQuery('');
    navigate(path);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--backdrop)] p-4 pt-20 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Global command palette"
    >
      <div className="fixed inset-0" onClick={() => setCommandPaletteOpen(false)} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-bg-surface shadow-elevated">
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search className="h-5 w-5 text-text-muted" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page or search AC-2026... (Esc to close)"
            aria-label="Command palette search"
            className="w-full bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim().toUpperCase().startsWith('AC-')) {
                handleSelect(`/search-ac?q=${encodeURIComponent(query.trim())}`);
              } else if (e.key === 'Enter' && filtered.length > 0) {
                handleSelect(filtered[0].path);
              }
            }}
          />
          <kbd className="rounded border border-border bg-bg-muted px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {query.trim().toUpperCase().startsWith('AC-') && (
            <button
              type="button"
              onClick={() => handleSelect(`/search-ac?q=${encodeURIComponent(query.trim())}`)}
              className="mb-1 flex w-full items-center justify-between rounded-xl bg-primary-soft px-3 py-2.5 text-left text-sm font-medium text-primary"
            >
              <span>Search Account &ldquo;{query.trim()}&rdquo;</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-text-muted">No matching pages found.</p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => handleSelect(item.path)}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm text-text transition-colors hover:bg-bg-muted"
              >
                <div>
                  <span className="font-medium">{item.label}</span>
                  <span className="ml-2 text-xs text-text-muted">{item.group}</span>
                </div>
                <ArrowRight className="h-4 w-4 text-text-muted" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
