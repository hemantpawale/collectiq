import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useAppMode } from '@/hooks/useAppMode';

export function MobileBottomSheet({
  open,
  onClose,
  title,
  snap = 'half',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  snap?: 'half' | 'full';
  children: React.ReactNode;
}) {
  const { prefersReducedMotion } = useAppMode();

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            drag="y"
            dragConstraints={{ top: 0, bottom: 260 }}
            dragElastic={0.2}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 400) onClose();
            }}
            initial={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
            animate={{ y: 0, opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
            transition={
              prefersReducedMotion
                ? { duration: 0.05 }
                : { type: 'spring', stiffness: 360, damping: 32 }
            }
            style={{ paddingBottom: 'calc(16px + env(safe-area-inset-bottom))' }}
            className={`relative z-10 flex w-full flex-col rounded-t-[28px] border-t border-border bg-bg-surface shadow-2xl ${
              snap === 'full' ? 'max-h-[90dvh]' : 'max-h-[75dvh]'
            }`}
          >
            <div className="flex flex-col items-center pt-2.5 pb-2 px-5 border-b border-border/60">
              <div className="mb-2 h-1 w-10 rounded-full bg-border-strong" />
              <div className="flex w-full items-center justify-between">
                <h2 className="text-[17px] font-semibold text-text">{title}</h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={onClose}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-bg-muted text-text-secondary active:scale-95"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 pt-4">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
