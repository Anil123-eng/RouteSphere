import Link from 'next/link';

export default function TrackLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/track" className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 text-lg font-black text-white">
              R
            </span>
            <span className="text-sm font-bold text-slate-900">RouteSphere</span>
          </Link>
          <Link href="/login" className="btn-secondary">
            Staff sign in
          </Link>
        </div>
      </header>
      <main className="px-4 py-10">{children}</main>
      <footer className="mx-auto max-w-4xl px-4 pb-10 text-center text-xs text-slate-400">
        Public tracking is privacy-limited: only masked recipient details and delivery progress are
        shown.
      </footer>
    </div>
  );
}
