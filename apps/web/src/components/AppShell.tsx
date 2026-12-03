'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { classNames, titleCase } from '@/lib/format';
import { Spinner } from './ui';

interface NavItem {
  href: string;
  label: string;
  roles: string[];
  icon: string;
}

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', roles: ['fleet_admin', 'dispatcher', 'warehouse_operator', 'driver', 'customer'], icon: '▦' },
  { href: '/shipments', label: 'Shipments', roles: ['fleet_admin', 'dispatcher', 'warehouse_operator', 'driver', 'customer'], icon: '▤' },
  { href: '/driver', label: 'Driver tasks', roles: ['driver', 'dispatcher', 'fleet_admin'], icon: '◉' },
  { href: '/warehouse', label: 'Warehouse', roles: ['warehouse_operator', 'dispatcher', 'fleet_admin'], icon: '▣' },
  { href: '/fleet', label: 'Fleet', roles: ['dispatcher', 'fleet_admin', 'warehouse_operator'], icon: '⛟' },
  { href: '/analytics', label: 'Analytics', roles: ['dispatcher', 'fleet_admin', 'warehouse_operator'], icon: '◔' },
  { href: '/notifications', label: 'Notifications', roles: ['dispatcher', 'fleet_admin'], icon: '✉' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Restoring your session…" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Redirecting to sign in…" />
      </div>
    );
  }

  const items = NAV.filter((item) => item.roles.includes(user.role));
  const displayName = user.full_name ?? user.fullName ?? user.email;

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
        <div className="flex h-16 items-center gap-2 border-b border-slate-200 px-5">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 text-lg font-black text-white">
            R
          </span>
          <div>
            <p className="text-sm font-bold leading-tight text-slate-900">RouteSphere</p>
            <p className="text-[11px] text-slate-500">Logistics control tower</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={classNames(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                  active
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                <span aria-hidden className="w-4 text-center text-base">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-slate-200 p-3">
          <Link
            href="/track"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            <span aria-hidden className="w-4 text-center">
              ⌖
            </span>
            Public tracking
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-sm font-black text-white">
              R
            </span>
            <span className="text-sm font-bold">RouteSphere</span>
          </div>
          <nav className="hidden items-center gap-1 lg:flex">
            {items.slice(0, 5).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={classNames(
                  'rounded-md px-2.5 py-1.5 text-sm font-medium',
                  pathname.startsWith(item.href)
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-tight text-slate-900">{displayName}</p>
              <p className="text-xs text-slate-500">{titleCase(user.role)}</p>
            </div>
            <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-700">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
            <button
              type="button"
              className="btn-secondary"
              onClick={async () => {
                await logout();
                router.replace('/login');
              }}
            >
              Sign out
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
