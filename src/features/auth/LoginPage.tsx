import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Lock } from 'lucide-react';
import { Button, FloatingInput } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { SafeUser } from '@/types';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const { addToast, setAppearance } = useUIStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [slowWakeBanner, setSlowWakeBanner] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const emailVal = watch('email');
  const passwordVal = watch('password');

  useEffect(() => {
    if (!isSubmitting) {
      setSlowWakeBanner(false);
      return;
    }
    const timer = setTimeout(() => setSlowWakeBanner(true), 2000);
    return () => clearTimeout(timer);
  }, [isSubmitting]);

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const data = await apiFetch<{ token: string; user: SafeUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setAuth(data.token, data.user);
      setAppearance('light');
      addToast({ title: `Welcome back, ${data.user.name}`, variant: 'success' });
      navigate('/', { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  const fillDemo = (email: string) => {
    setValue('email', email, { shouldValidate: true });
    setValue('password', 'Demo@12345', { shouldValidate: true });
  };

  return (
    <div
      style={{ background: 'linear-gradient(135deg, var(--navy-900) 0%, var(--navy-800) 100%)' }}
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10"
    >
      {/* Subtle orange ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-accent/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/4 h-80 w-80 rounded-full bg-brand/15 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md space-y-6">
        <div className="text-center">
          <img
            src="/brand/solvance-logo-reversed.svg"
            alt="Solvance"
            className="mx-auto h-10 w-auto object-contain"
          />
          <p className="mt-2 text-sm text-sidebar-fg">
            Debt Collection &amp; Contact-Center Management
          </p>
        </div>

        <div className="rounded-card border border-border bg-white p-6 text-navy-900 shadow-elevated sm:p-8">
          <div className="mb-5 flex justify-center border-b border-border pb-4">
            <img
              src="/brand/solvance-logo-primary.svg"
              alt="Solvance"
              className="h-10 w-auto object-contain"
            />
          </div>
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <FloatingInput
              label="Email address"
              type="email"
              autoComplete="email"
              hasValue={Boolean(emailVal)}
              error={errors.email?.message}
              className="bg-white text-navy-900"
              {...register('email')}
            />
            <FloatingInput
              label="Password"
              type="password"
              autoComplete="current-password"
              hasValue={Boolean(passwordVal)}
              error={errors.password?.message}
              className="bg-white text-navy-900"
              {...register('password')}
            />

            {serverError && (
              <div
                role="alert"
                className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg"
              >
                {serverError}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              <Lock className="h-4 w-4" />
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </Button>
            {slowWakeBanner && (
              <p className="text-center text-[11px] text-navy-600">
                Connecting to Solvance server (cold-start wake may take up to 20s)...
              </p>
            )}
          </form>

          <div className="mt-6 border-t border-border pt-4">
            <p className="mb-2 text-xs font-medium text-navy-700">
              Platform Super Admin Quick-Fill:
            </p>
            <button
              type="button"
              onClick={() => fillDemo('superadmin@demo.com')}
              className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-3 text-xs font-medium text-navy-800 transition-colors hover:border-primary hover:text-primary"
            >
              Super Admin: superadmin
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
