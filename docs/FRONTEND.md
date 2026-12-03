# Frontend

## Stack

- Next.js 15.5 App Router, React 19, TypeScript strict mode
- Tailwind CSS 3.4 with a small design system (`components/ui.tsx`)
- Client-side data layer with typed fetch helpers (`lib/api.ts`)
- Vitest + React Testing Library for unit/component tests
- Playwright for browser smoke tests

## Routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/login` | public | Credentials + one-click demo accounts |
| `/dashboard` | authenticated | KPIs, fleet map, fleet health, recent shipments |
| `/shipments` | authenticated, scoped | Search, filters, pagination, creation modal |
| `/shipments/[id]` | authenticated, scoped | Detail, assignment, status flow, proof, route, GPS history |
| `/driver` | driver (also visible to ops) | Task cards, start transit, proof hand-off |
| `/warehouse` | warehouse / ops | Inbound, outbound and vehicle mix per depot |
| `/fleet` | ops | Vehicles, drivers, maintenance, create vehicle |
| `/analytics` | ops | Status distribution, warehouse throughput, fleet health |
| `/notifications` | ops | Outbox log, delivery stats, dead-letter retry |
| `/track` | public | Privacy-limited tracking lookup |
| `/track/[reference]?phone=…` | public | Deep link into a tracking result |

`/` redirects to `/dashboard`; unauthenticated visitors are redirected to `/login`.

## Role-aware UI

The navigation in `components/AppShell.tsx` is filtered by role. Actions are hidden *and* enforced
server-side:

- dispatchers and fleet admins can create shipments, assign resources, optimize routes and cancel;
- drivers can start transit and capture proof only for their own assignments;
- warehouse operators see only their warehouse's shipments and read-only fleet data;
- customers see only their own shipments, with no raw GPS history.

Hiding a control is a usability decision; the API remains the security boundary.

## Data fetching

`lib/api.ts` is a single typed client:

- attaches the bearer token from `localStorage`;
- retries once after a 401 by rotating the refresh token;
- normalises errors into `ApiError` with status, code and message;
- exposes one object per domain (`authApi`, `shipmentsApi`, `fleetApi`, `warehousesApi`,
  `routesApi`, `trackingApi`, `notificationsApi`, `integrationsApi`, `publicApi`).

`lib/useApi.ts` wraps a loader in loading/error/data state with an explicit `reload()` so mutations
can refresh the affected views without a global store.

Auth state lives in `lib/auth.tsx` (`AuthProvider` + `useAuth`). The token pair is stored client-side
for the demo; a production build should move refresh tokens to `HttpOnly` cookies. This trade-off is
called out in [SECURITY.md](SECURITY.md).

## Map

`components/MapCanvas.tsx` projects latitude/longitude into a schematic SVG. It deliberately does not
load third-party tiles, so the demo needs no map API key and no external network access. The component
is labelled as a schematic projection in the UI. Replacing it with Mapbox/Leaflet only requires
implementing the same `MapPoint[]` contract.

## Accessibility and UX

- Every input has an associated `<label>`; selects and filters have `aria-label` where visual labels
  are omitted.
- Errors render in `role="alert"` regions.
- Status is never conveyed by colour alone — badges always include text.
- Tables are horizontally scrollable on narrow screens; the shell collapses to a drawer.
- Loading, empty and error states are explicit components rather than blank screens.

## Tests

```
src/lib/format.test.ts                   7 tests  formatting edge cases
src/components/StatusBadge.test.tsx      3 tests  tone mapping, fallback
src/components/PublicTrackingView.test.tsx 2 tests lookup, privacy-safe error
src/app/login/page.test.tsx              1 test   demo account + redirect
e2e/smoke.spec.ts                        4 tests  login, guard, tracking, error
```

Run:

```bash
npm run test --workspace apps/web
npm run build --workspace apps/web
npm run e2e --workspace apps/web
```

Playwright starts the production server on port 3100 and reuses an existing server outside CI.
