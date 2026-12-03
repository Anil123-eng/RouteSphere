import Link from 'next/link';

const NAV_LINKS = [
  { href: '/track', label: 'Tracking' },
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/shipments', label: 'Shipments' },
  { href: '/fleet', label: 'Fleet' },
];

const FEATURES = [
  {
    title: 'Shipments',
    description:
      'Create, track and manage shipment orders from pickup to delivery with full status history.',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-teal-600"
      >
        <path d="M17 8l-5 5-5-5" />
        <path d="M21 12v2c0 1.1-0.9 2-2 2H6c-1.1 0-2-0.9-2-2V6c0-1.1 0.9-2 2-2h11c1.1 0 2 0.9 2 2z" />
        <path d="M16 21V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2z" />
      </svg>
    ),
  },
  {
    title: 'Fleet Management',
    description:
      'Monitor vehicles, drivers, maintenance schedules and capacity in one operational view.',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-teal-600"
      >
        <rect x="2" y="7" width="20" height="11" rx="2" ry="2" />
        <path d="M11 13h1M5 17h4M15 17h4" />
        <path d="M3 17v-2a1 1 0 0 1 1-1h2" />
        <path d="M18 17v-2a1 1 0 0 1 1-1h2" />
      </svg>
    ),
  },
  {
    title: 'Live Tracking',
    description:
      'View trusted latest positions from GPS events, with duplicate and out-of-order fixes handled.',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-teal-600"
      >
        <path d="M12 2L2 7l10 5 10-5-10-5z" />
        <path d="M2 17l10 5 10-5" />
        <path d="M12 12l-2-3" />
      </svg>
    ),
  },
  {
    title: 'Route Planning',
    description:
      'Capacity- and window-aware sequencing with nearest-neighbour and bounded 2-opt optimization.',
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-teal-600"
      >
        <path d="M3 12a9 9 0 0 0 9 9c4.714 0 9-3 9-9" />
        <path d="M22 12a9 9 0 0 0-9-9c-4.714 0-9 3-9 9" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    ),
  },
];

const SUMMARY_STATS = [
  { label: 'Shipments on the way', value: '3' },
  { label: 'Deliveries today', value: '12' },
];

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-teal-600 text-white font-black text-lg">
        R
      </div>
      <span className="text-xl font-bold tracking-tight text-navy-900">RouteSphere</span>
    </div>
  );
}

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="text-sm font-medium text-navy-600 hover:text-teal-600 transition-colors"
    >
      {label}
    </Link>
  );
}

function FeatureCard({ title, description, icon }: (typeof FEATURES)[number]) {
  return (
    <div className="card">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-600 mb-4">
        {icon}
      </div>
      <h3 className="text-lg font-bold text-navy-900 mb-2">{title}</h3>
      <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center">
      <p className="text-2xl font-bold text-navy-900 tabular-nums">{value}</p>
      <p className="mt-1 text-xs font-medium text-slate-500 uppercase tracking-wider">{label}</p>
    </div>
  );
}

function HeroMap() {
  return (
    <div className="relative h-[360px] w-full rounded-2xl border border-navy-100 bg-[#f3f7fb] overflow-hidden">
      <svg
        className="absolute inset-0 w-full h-full"
        viewBox="0 0 400 300"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="mapGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#eef2f7" />
          </linearGradient>
        </defs>
        <rect width="400" height="300" fill="url(#mapGradient)" />

        {/* Grid roads */}
        <path
          d="M 60 20 L 60 280 M 140 20 L 140 280 M 220 20 L 220 280 M 300 20 L 300 280 M 380 20 L 380 280"
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <path
          d="M 20 60 L 380 60 M 20 140 L 380 140 M 20 220 L 380 220"
          stroke="#cbd5e1"
          strokeWidth="1"
        />

        {/* Route line */}
        <path
          d="M 100 140 Q 200 100 300 140"
          fill="none"
          stroke="#0f766e"
          strokeWidth="3"
          strokeDasharray="6 4"
        />

        {/* Truck on route */}
        <g transform="translate(220, 128)">
          <rect x="-16" y="-7" width="32" height="14" rx="2" fill="#17202d" />
          <rect x="-14" y="-14" width="12" height="6" rx="1" fill="#17202d" />
          <circle cx="-10" cy="3" r="2.5" fill="#374151" />
          <circle cx="10" cy="3" r="2.5" fill="#374151" />
          <path d="M -12 -7 L -4 -13 L 4 -7 Z" fill="#0f766e" />
        </g>

        {/* Origin marker */}
        <g transform="translate(100, 140)">
          <circle cx="0" cy="0" r="8" fill="#14b8a6" />
          <circle cx="0" cy="0" r="3" fill="#ffffff" />
          <path d="M -4 -14 L 0 -8 L 4 -14" stroke="#14b8a6" strokeWidth="2" fill="none" />
        </g>

        {/* Destination marker */}
        <g transform="translate(300, 140)">
          <circle cx="0" cy="0" r="8" fill="#dc2626" />
          <circle cx="0" cy="0" r="3" fill="#ffffff" />
          <path d="M -4 -14 L 0 -8 L 4 -14" stroke="#dc2626" strokeWidth="2" fill="none" />
        </g>

        {/* ETA badge */}
        <g transform="translate(200, 100)">
          <rect x="-34" y="-10" width="68" height="24" rx="6" fill="#ffffff" stroke="#e2e8f0" />
          <text x="0" y="4" textAnchor="middle" fontSize="12" fontWeight="600" fill="#17202d" fontFamily="system-ui, sans-serif">
            ETA 14 min
          </text>
        </g>
      </svg>

      <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2 rounded-lg bg-white/90 px-3 py-2 text-xs font-medium text-navy-700 shadow-sm border border-navy-100">
        <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
        Live tracking
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#f6f8fb] text-navy-900">
      <header className="sticky top-0 z-20 bg-white/80 backdrop-blur border-b border-navy-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between">
            <Link href="/" className="flex items-center gap-2">
              <Logo />
            </Link>
            <nav className="hidden md:flex items-center gap-8">
              {NAV_LINKS.map((link) => (
                <NavLink key={link.href} href={link.href} label={link.label} />
              ))}
            </nav>
            <div className="flex items-center gap-3">
              <Link href="/login" className="hidden sm:block">
                <button className="text-sm font-medium text-navy-600 hover:text-teal-600 transition-colors">
                  Sign in
                </button>
              </Link>
              <button className="btn-primary hidden sm:block">
                Get started
              </button>
              <button className="md:hidden text-sm font-medium text-navy-600">
                Menu
              </button>
            </div>
          </div>
        </div>
      </header>

      <section className="py-16 lg:py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="lg:grid lg:grid-cols-2 lg:items-center lg:gap-12">
            <div className="text-center lg:text-left lg:pt-8">
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-tight mb-6">
                Logistics, made simple
              </h1>
              <p className="text-lg text-slate-600 mb-8 max-w-lg mx-auto lg:mx-auto">
                Manage shipments, dispatch drivers and track deliveries in real time. A trusted
                control tower for your fleet — even when GPS events arrive late, out of order or
                more than once.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center lg:justify-start">
                <Link href="/track" className="btn-primary w-full sm:w-auto">
                  Track a shipment
                </Link>
                <Link href="/login" className="btn-secondary w-full sm:w-auto">
                  Sign in to dashboard
                </Link>
              </div>
            </div>
            <div className="mt-8 lg:mt-0">
              <HeroMap />
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 bg-white border-y border-navy-100 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold tracking-tight mb-3">Built for modern logistics</h2>
            <p className="text-lg text-slate-600 max-w-2xl mx-auto">
              Everything you need to run fleet operations — from order intake to proof of delivery.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => (
              <FeatureCard key={feature.title} {...feature} />
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto">
          <div className="rounded-2xl bg-gradient-to-b from-teal-600 to-navy-800 p-8 sm:p-12 text-center shadow-lg">
            <h2 className="text-3xl font-bold text-white mb-6">Ready to streamline your fleet?</h2>
            <div className="grid gap-6 sm:grid-cols-2 mb-8">
              {SUMMARY_STATS.map((stat) => (
                <SummaryStat key={stat.label} {...stat} />
              ))}
            </div>
            <Link href="/track">
              <button className="inline-flex items-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-semibold text-teal-600 hover:bg-teal-50 transition-colors">
                View analytics
              </button>
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-navy-100 bg-white px-4 sm:px-6 lg:px-8 py-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Logo />
          </div>
          <p className="text-sm text-slate-500">
            RouteSphere demo environment · GPS projections use simulated data · Integrations are
            sandbox-labelled
          </p>
        </div>
      </footer>
    </main>
  );
}
