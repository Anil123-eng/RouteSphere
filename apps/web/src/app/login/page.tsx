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
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace(homeForRole(user.role));
    }
  }, [loading, user, router]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const nextUser = await login(email.trim(), password);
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

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-xl font-black text-white">
              R
            </span>
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">
            Use a demo account below or your own credentials.
          </p>

          <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="label" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>

            {error ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                {error}
              </div>
            ) : null}

            <button type="submit" className="btn-primary w-full" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="mt-8">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Demo accounts
            </p>
            <div className="flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(account.password);
                  }}
                >
                  {account.label}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-8 text-sm text-slate-500">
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
