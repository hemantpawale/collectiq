import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'solvance-a2hs-dismissed';

export function AddToHomePrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosTip, setShowIosTip] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(DISMISS_KEY) === '1') return;
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((navigator as { standalone?: boolean }).standalone);
      if (isStandalone) return;
    } catch {
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIos) {
      setShowIosTip(true);
      setVisible(true);
    }

    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  if (!visible) return null;

  return (
    <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary-soft/60 px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-2.5 min-w-0">
        {showIosTip ? (
          <Share className="h-4 w-4 shrink-0 text-primary" />
        ) : (
          <Download className="h-4 w-4 shrink-0 text-primary" />
        )}
        <div className="min-w-0">
          <p className="font-semibold text-text">Install Solvance App</p>
          <p className="truncate text-[11px] text-text-secondary">
            {showIosTip
              ? 'Tap Share → Add to Home Screen'
              : 'Add to your home screen for quick access'}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {!showIosTip && deferredPrompt && (
          <button
            type="button"
            onClick={async () => {
              await deferredPrompt.prompt();
              await deferredPrompt.userChoice;
              dismiss();
            }}
            className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            Install
          </button>
        )}
        <button
          type="button"
          aria-label="Dismiss install prompt"
          onClick={dismiss}
          className="rounded-full p-1 text-text-muted hover:text-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
