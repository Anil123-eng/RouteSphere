'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, authApi } from '@/lib/api';

const ROLE_OPTIONS = [
  { label: 'Driver', value: 'driver' },
  { label: 'Dispatcher', value: 'dispatcher' },
  { label: 'Manager', value: 'fleet_admin' },
];

interface FormState {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  role: string;
}

const INITIAL: FormState = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
  role: 'driver',
};

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(INITIAL);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function validate(): boolean {
    const next: Partial<Record<keyof FormState, string>> = {};
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      next.fullName = 'Full name is required (min 2 characters)';
    }
    if (!form.email.trim()) {
      next.email = 'Email address is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Enter a valid email address';
    }
    if (!form.phone.trim()) {
      next.phone = 'Mobile number is required';
    } else if (form.phone.replace(/\D/g, '').length < 6) {
      next.phone = 'Enter a valid mobile number';
    }
    if (!form.password) {
      next.password = 'Password is required';
    } else if (form.password.length < 8) {
      next.password = 'Password must be at least 8 characters';
    }
    if (!form.confirmPassword) {
      next.confirmPassword = 'Confirm your password';
    } else if (form.confirmPassword !== form.password) {
      next.confirmPassword = 'Passwords do not match';
    }
    if (!form.role) {
      next.role = 'Select a role';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setServerError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      await authApi.register({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        role: form.role,
      });
      router.replace('/login?registered=1');
    } catch (err) {
      setServerError(
        err instanceof ApiError
          ? err.message
          : 'Registration failed. Check your connection and try again.',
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
            Join the control tower.
          </h1>
          <p className="mt-4 text-slate-300">
            Create your RouteSphere account to manage shipments, dispatch drivers and track
            deliveries in real time.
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
            <h2 className="text-2xl font-bold text-slate-900">Create account</h2>
            <p className="mt-1 text-sm text-slate-500">
              Fill in your details to get started.
            </p>

            <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
              <div>
                <label className="label" htmlFor="fullName">
                  Full name
                </label>
                <input
                  id="fullName"
                  className="input"
                  type="text"
                  autoComplete="name"
                  placeholder="Asha Rao"
                  value={form.fullName}
                  onChange={(event) => update('fullName', event.target.value)}
                  aria-invalid={Boolean(errors.fullName)}
                />
                {errors.fullName ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{errors.fullName}</p>
                ) : null}
              </div>

              <div>
                <label className="label" htmlFor="email">
                  Email address
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={(event) => update('email', event.target.value)}
                  aria-invalid={Boolean(errors.email)}
                />
                {errors.email ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{errors.email}</p>
                ) : null}
              </div>

              <div>
                <label className="label" htmlFor="phone">
                  Mobile number
                </label>
                <input
                  id="phone"
                  className="input"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+91 98000 00000"
                  value={form.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  aria-invalid={Boolean(errors.phone)}
                />
                {errors.phone ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{errors.phone}</p>
                ) : null}
              </div>

              <div>
                <label className="label" htmlFor="role">
                  Role
                </label>
                <select
                  id="role"
                  className="input"
                  value={form.role}
                  onChange={(event) => update('role', event.target.value)}
                  aria-invalid={Boolean(errors.role)}
                >
                  {ROLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {errors.role ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{errors.role}</p>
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
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={form.password}
                    onChange={(event) => update('password', event.target.value)}
                    aria-invalid={Boolean(errors.password)}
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
                {errors.password ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{errors.password}</p>
                ) : null}
              </div>

              <div>
                <label className="label" htmlFor="confirmPassword">
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="confirmPassword"
                    className="input pr-10"
                    type={showConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={form.confirmPassword}
                    onChange={(event) => update('confirmPassword', event.target.value)}
                    aria-invalid={Boolean(errors.confirmPassword)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500 hover:text-brand-600"
                    aria-label={showConfirm ? 'Hide password' : 'Show password'}
                  >
                    {showConfirm ? 'Hide' : 'Show'}
                  </button>
                </div>
                {errors.confirmPassword ? (
                  <p className="mt-1 text-xs font-medium text-rose-600">{errors.confirmPassword}</p>
                ) : null}
              </div>

              {serverError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                >
                  {serverError}
                </div>
              ) : null}

              <button
                type="submit"
                className="btn-primary w-full"
                disabled={submitting}
              >
                {submitting ? 'Creating account…' : 'Register'}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-500">
              Already have an account?{' '}
              <Link
                href="/login"
                className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
              >
                Login
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}