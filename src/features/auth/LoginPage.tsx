import { useState } from 'react';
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

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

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
              error={errors.email?.message}
              className="bg-white text-navy-900"
              {...register('email')}
            />
            <FloatingInput
              label="Password"
              type="password"
              autoComplete="current-password"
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
          </form>

          <div className="mt-6 border-t border-border pt-4">
            <p className="mb-2 text-xs font-medium text-navy-700">
              Quick-fill demo accounts (Demo@12345):
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Super Admin', email: 'superadmin@demo.com' },
                { label: 'Agency Admin', email: 'admin@demo.com' },
                { label: 'Employee', email: 'agent@demo.com' },
                { label: 'Zenith Admin', email: 'zenith.admin@demo.com' },
                { label: 'Manager', email: 'manager@demo.com' },
                { label: 'FOS', email: 'fos@demo.com' },
              ].map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc.email)}
                  className="min-h-[38px] rounded-lg border border-border bg-bg px-2.5 text-xs font-medium text-navy-800 transition-colors hover:border-primary hover:text-primary"
                >
                  {acc.label}: {acc.email.split('@')[0]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
