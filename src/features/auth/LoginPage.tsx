import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, KeyRound, Lock, X } from 'lucide-react';
import { Button, FloatingInput } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { SessionMeta, useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { SafeUser } from '@/types';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  rememberMe: z.boolean().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface LoginResponse {
  token: string;
  accessToken: string;
  refreshToken: string;
  expiresInSec: number;
  session: SessionMeta;
  user: SafeUser;
}

export function LoginPage() {
  const navigate = useNavigate();
  const authState = useAuthStore((s) => s.authState);
  const token = useAuthStore((s) => s.token);
  const sessionMessage = useAuthStore((s) => s.sessionMessage);
  const setAuth = useAuthStore((s) => s.setAuth);
  const { addToast } = useUIStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [slowWakeBanner, setSlowWakeBanner] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Forgot / Reset Password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotNotice, setForgotNotice] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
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

  if (authState === 'authenticated' && token) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    if (isSubmitting) return;
    setServerError(null);
    try {
      const data = await apiFetch<LoginResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: values.email.trim(),
          password: values.password,
          rememberMe: Boolean(values.rememberMe),
        }),
      });
      setAuth(data.token, data.user, {
        refreshToken: data.refreshToken,
        session: data.session,
        rememberMe: Boolean(values.rememberMe),
      });
      addToast({ title: `Welcome back, ${data.user.name}`, variant: 'success' });
      navigate('/', { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotBusy) return;
    setForgotError(null);
    setForgotNotice(null);
    setForgotBusy(true);
    try {
      const res = await apiFetch<{ message: string; devResetToken?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });
      setForgotNotice(res.message);
      if (res.devResetToken) {
        setResetTokenInput(res.devResetToken);
      }
      setForgotStep('reset');
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Failed to request password reset');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotBusy) return;
    setForgotError(null);
    setForgotBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: resetTokenInput.trim(),
          newPassword: newPasswordInput,
        }),
      });
      addToast({ title: res.message || 'Password reset successful', variant: 'success' });
      setForgotOpen(false);
      setForgotStep('request');
      setResetTokenInput('');
      setNewPasswordInput('');
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setForgotBusy(false);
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
            <div className="relative">
              <FloatingInput
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                hasValue={Boolean(passwordVal)}
                error={errors.password?.message}
                className="bg-white pr-10 text-navy-900"
                {...register('password')}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-3.5 text-navy-500 hover:text-navy-800"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="flex cursor-pointer items-center gap-2 text-navy-700 select-none">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border accent-brand"
                  {...register('rememberMe')}
                />
                <span>Remember me (30 days)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(emailVal || '');
                  setForgotError(null);
                  setForgotNotice(null);
                  setForgotStep('request');
                  setForgotOpen(true);
                }}
                className="font-medium text-brand hover:underline"
              >
                Forgot password?
              </button>
            </div>

            {sessionMessage && !serverError && (
              <div
                role="status"
                className="rounded-control border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"
              >
                {sessionMessage}
              </div>
            )}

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
                Waking up Solvance server... Please wait up to 20s on first request.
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

      {forgotOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 text-navy-900 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-brand" />
                <h2 className="text-base font-bold">Reset Password</h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setForgotOpen(false)}
                className="rounded-lg p-1 text-navy-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {forgotNotice && (
              <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {forgotNotice}
              </div>
            )}
            {forgotError && (
              <div className="mb-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger-fg">
                {forgotError}
              </div>
            )}

            {forgotStep === 'request' ? (
              <form onSubmit={handleRequestReset} className="space-y-4">
                <p className="text-xs text-navy-600">
                  Enter your account email address to generate a password reset token.
                </p>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setForgotOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={forgotBusy}>
                    {forgotBusy ? 'Sending...' : 'Request Reset'}
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-navy-700">
                    Reset Token
                  </label>
                  <input
                    type="text"
                    required
                    value={resetTokenInput}
                    onChange={(e) => setResetTokenInput(e.target.value)}
                    placeholder="Paste reset token"
                    className="w-full rounded-lg border border-border px-3 py-2 text-xs font-mono focus:border-brand focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-navy-700">
                    New Password (min 8 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full rounded-lg border border-border px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setForgotStep('request')}>
                    Back
                  </Button>
                  <Button type="submit" disabled={forgotBusy}>
                    {forgotBusy ? 'Updating...' : 'Reset Password'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
