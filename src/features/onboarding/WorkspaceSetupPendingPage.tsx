import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';

export function WorkspaceSetupPendingPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);
  const [checking, setChecking] = useState(false);

  const handleCheckAgain = async () => {
    setChecking(true);
    try {
      const res = await apiFetch<{ subscriptionStatus: 'pending' | 'active' | 'suspended' }>(
        '/subscription/status',
      );
      if (res.subscriptionStatus === 'active' && user) {
        setUser({ ...user, subscriptionStatus: 'active' });
        navigate('/', { replace: true });
      }
    } catch {
      // ignore
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-text flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-8 text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Clock className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <h1 className="font-heading text-xl font-bold text-navy">
            Your admin is setting up the workspace
          </h1>
          <p className="text-sm leading-relaxed text-text-secondary">
            Your Agency Admin needs to select a subscription plan before team members can access the Solvance recovery workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Button variant="primary" onClick={handleCheckAgain} disabled={checking}>
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Check status
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </Card>
    </div>
  );
}
