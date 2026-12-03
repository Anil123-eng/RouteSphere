'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { homeForRole, useAuth } from '@/lib/auth';

const DEMO_ACCOUNTS = [
  { label: 'Dispatcher', email: 'dispatcher@routesphere.test', password: 'Password123!' },
  { label: 'Fleet admin', email: 'admin@routesphere.test', password: 'Password123!' },
  { label: 'Driver', email: 'driver@routesphere.test', password: 'Password123!' },
  { label: 'Warehouse', email: 'warehouse@routesphere.test', password: 'Password123!' },
  { label: 'Customer', email: 'customer@routesphere.test', password: 'Password123!' },
];

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('dispatcher@routesphere.test');
  const [password, setPassword] = useState('Password123!');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace(homeForRole(user.role));
    }
  }, [loading, user, router]);

  function validate(): boolean {
    const next: { email?: string; password?: string } = {};
    if (!email.trim()) {
      next.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = 'Enter a valid email address';
    }
    if (!password) {
      next.password = 'Password is required';
    } else if (password.length < 8) {
      next.password = 'Password must be at least 8 characters';
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const nextUser = await login(email.trim(), password);
      if (rememberMe && typeof window !== 'undefined') {
        window.localStorage.setItem('routesphere.rememberedEmail', email.trim());
      }
      router.replace(homeForRole(nextUser.role));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Sign in failed. Check your connection and try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-900 p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-xl font-black">
            R
          </span>
          <span className="text-lg font-bold">RouteSphere</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-bold leading-tight">
            One control tower for every delivery.
          </h1>
          <p className="mt-4 text-slate-300">
            Plan routes, dispatch drivers, watch the fleet live and keep customers informed —
            with an auditable record of every GPS fix, even when events arrive late, out of
            order or twice.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            <li>• Capacity- and window-aware route optimization</li>
            <li>• Trustworthy latest-position projection with anomaly quarantine</li>
            <li>• Proof of delivery, notifications and operational analytics</li>
          </ul>
        </div>
        <p className="text-xs text-slate-500">
          Demo environment · deterministic sandbox integrations are clearly labelled in-app.
        </p>
      </div>

      <div className="flex items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-md">
          <div className="mb-8 flex justify-center lg:hidden">
            <div className="flex items-center gap-2">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-xl font-black text-white">
                R
              </span>
              <span className="text-lg font-bold text-slate-900">RouteSphere</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <h2 className="text-2xl font-bold text-slate-900">Welcome back</h2>
            <p className="mt-1 text-sm text-slate-500">
              Sign in to your RouteSphere account.
            </p>

            <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
              <div>
                <label className="label" htmlFor="email">
                  Email address
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  autoComplete="username"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                />
                {fieldErrors.email ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.email}</p>
                ) : null}
              </div>

              <div>
                <label className="label" htmlFor="password">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    className="input pr-10"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500 hover:text-brand-600"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {fieldErrors.password ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.password}</p>
                ) : null}
              </div>

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  Remember me
                </label>
                <Link
                  href="/forgot-password"
                  className="text-sm font-semibold text-brand-600 hover:text-brand-700 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                >
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                className="btn-primary w-full"
                disabled={submitting}
              >
                {submitting ? 'Signing in…' : 'Login'}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-500">
              New user?{' '}
              <Link
                href="/register"
                className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
              >
                Register here
              </Link>
            </p>
          </div>

          <div className="mt-6">
            <p className="mb-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">
              Demo accounts
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(account.password);
                    setFieldErrors({});
                  }}
                >
                  {account.label}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            Tracking a parcel?{' '}
            <Link className="font-semibold text-brand-700 hover:underline" href="/track">
              Open public tracking
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}