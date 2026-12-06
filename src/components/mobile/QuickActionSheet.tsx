import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Download,
  FileBarChart2,
  FileSpreadsheet,
  Filter,
  FolderPlus,
  MessageSquarePlus,
  Phone,
  PhoneCall,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/useAuthStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { triggerHaptic } from '@/hooks/useAppMode';

interface QuickTile {
  id: string;
  label: string;
  Icon: typeof Phone;
  onPress: () => void;
}

export function QuickActionSheet({
  open,
  onClose,
  reducedMotion,
}: {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
}) {
  const navigate = useNavigate();
  const userRole = useAuthStore((s) => s.user?.role);
  const setSoftphoneOpen = useTelephonyStore((s) => s.setSoftphoneOpen);
  const addToast = useUIStore((s) => s.addToast);
  const sheetRef = useRef<HTMLDivElement>(null);

  const isAdminOrManager = ['Super Admin', 'Agency Admin', 'Admin', 'Manager'].includes(
    userRole || '',
  );

  useEffect(() => {
    if (!open) return;
    sheetRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const runAction = (fn: () => void) => {
    triggerHaptic();
    onClose();
    fn();
  };

  const tiles: QuickTile[] = [
    {
      id: 'dial',
      label: 'Dial',
      Icon: Phone,
      onPress: () => setSoftphoneOpen(true),
    },
    {
      id: 'smart-obd',
      label: 'Smart OBD',
      Icon: PhoneCall,
      onPress: () => navigate('/smart-obd'),
    },
    {
      id: 'add-remark',
      label: 'Add Remark',
      Icon: MessageSquarePlus,
      onPress: () => navigate('/search-ac'),
    },
    {
      id: 'create-portfolio',
      label: 'New Portfolio',
      Icon: FolderPlus,
      onPress: () =>
        navigate(isAdminOrManager ? '/portfolio-settings/create' : '/allocations'),
    },
    {
      id: 'allocate',
      label: 'Allocate',
      Icon: Users,
      onPress: () => navigate('/allocations'),
    },
    {
      id: 'upload-excel',
      label: 'Upload Excel',
      Icon: FileSpreadsheet,
      onPress: () =>
        navigate(isAdminOrManager ? '/portfolio-settings/excel-to-csv' : '/tasks'),
    },
    {
      id: 'call-report',
      label: 'Call Report',
      Icon: FileBarChart2,
      onPress: () => navigate('/reports'),
    },
    {
      id: 'agent-feedback',
      label: 'Call Logs',
      Icon: SlidersHorizontal,
      onPress: () => navigate('/call-logs'),
    },
    {
      id: 'filters',
      label: 'Filters',
      Icon: Filter,
      onPress: () => navigate('/?openFilters=1'),
    },
    {
      id: 'export',
      label: 'Export',
      Icon: Download,
      onPress: () => navigate('/reports'),
    },
    {
      id: 'refresh',
      label: 'Refresh',
      Icon: RefreshCw,
      onPress: () => {
        window.dispatchEvent(new CustomEvent('solvance:refresh'));
        addToast({ title: 'Refreshing data...', variant: 'default' });
      },
    },
    {
      id: 'settings',
      label: 'Settings',
      Icon: Settings,
      onPress: () => navigate('/more'),
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-30">
          {/* Soft blur/dim backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/25 backdrop-blur-sm"
          />

          {/* Floating 4-Column Quick Action Card anchored above "+" */}
          <motion.div
            id="mobile-quick-actions"
            ref={sheetRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Quick Actions"
            drag="y"
            dragConstraints={{ top: 0, bottom: 120 }}
            dragElastic={0.18}
            onDragEnd={(_, info) => {
              if (info.offset.y > 60) onClose();
            }}
            style={{
              bottom: 'calc(var(--nav-h) + 24px + env(safe-area-inset-bottom))',
              transformOrigin: 'bottom right',
            }}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 14 }}
            transition={
              reducedMotion
                ? { duration: 0.05 }
                : { type: 'spring', stiffness: 380, damping: 28 }
            }
            className="fixed inset-x-4 rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-4 shadow-[var(--shadow-float)] backdrop-blur-[20px] backdrop-saturate-[180%] outline-none supports-[not(backdrop-filter:blur(1px))]:bg-bg-surface"
          >
            <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-border-strong/70" />
            <div className="grid grid-cols-4 gap-2.5">
              {tiles.map((tile, idx) => {
                const Icon = tile.Icon;
                return (
                  <motion.button
                    key={tile.id}
                    type="button"
                    onClick={() => runAction(tile.onPress)}
                    initial={
                      reducedMotion
                        ? { opacity: 1 }
                        : { opacity: 0, scale: 0.9, filter: 'blur(4px)' }
                    }
                    animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { duration: 0.2, delay: idx * 0.02 }
                    }
                    className="flex flex-col items-center gap-1.5 rounded-2xl p-1.5 text-center active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#115E59]/40 bg-[#0B2A2F] text-white shadow-sm">
                      <Icon className="h-5 w-5 text-white" strokeWidth={1.85} />
                    </span>
                    <span className="text-[11px] font-medium leading-tight text-text">
                      {tile.label}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
