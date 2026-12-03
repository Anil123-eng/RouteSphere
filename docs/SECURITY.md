# Security

## Authentication

| Token | Lifetime | Storage | Notes |
| --- | --- | --- | --- |
| Access JWT | 15 min (`ACCESS_TOKEN_TTL`) | client memory/localStorage in the demo | `sub`, `role`, `jti`; HS256 with a dedicated secret |
| Refresh token | 7 days (`REFRESH_TOKEN_TTL_DAYS`) | SHA-256 hash in `refresh_tokens` | opaque 48-byte random value, never stored in plaintext |

Refresh rotation:

1. `POST /auth/refresh` looks up the hash.
2. If the token is unknown, expired or revoked → `401`.
3. If it was already rotated (`replaced_by` set) → **reuse detected**; every token in the `family_id`
   is revoked and the request fails.
4. Otherwise the old token is marked revoked and a new pair in the same family is issued.

Logout revokes the presented refresh token. The access token remains valid until expiry by design
(short TTL); production deployments can add a deny-list keyed by `jti`.

Passwords are hashed with bcrypt (cost 10). Login returns the same generic error for unknown email
and wrong password, and disabled accounts cannot authenticate.

## Authorization

Two layers:

1. **Route layer** — `requireRoles(...)` rejects a role before any business logic runs.
2. **Resource layer** — `canViewShipment` / `assertCanViewShipment` and per-module checks decide
   whether *this* user may touch *this* record.

| Capability | fleet_admin | dispatcher | warehouse_operator | driver | customer |
| --- | --- | --- | --- | --- | --- |
| Create/assign/cancel shipments | ✅ | ✅ | ❌ | ❌ | ❌ |
| Change shipment status | ✅ | ✅ | ❌ | own only | ❌ |
| Capture proof | ✅ | ✅ | ❌ | own only | ❌ |
| View shipment | all | all | own warehouse | own assignment | own orders |
| Raw GPS history | ✅ | ✅ | ❌ | own shipment | ❌ |
| Fleet / drivers / maintenance | full | read + schedule/complete | read | ❌ | ❌ |
| Warehouses | full | read | read | ❌ | ❌ |
| Notifications | full | read | ❌ | ❌ | ❌ |
| Create users / vehicles / warehouses | ✅ | ❌ | ❌ | ❌ | ❌ |
| Route optimization | ✅ | ✅ | ❌ | ❌ | ❌ |

Warehouse operators are additionally constrained by `users.warehouse_id`: shipment lists and detail
access are filtered to `origin_warehouse_id = user.warehouse_id`. A warehouse operator without a
warehouse assignment sees nothing rather than everything.

## Public tracking privacy

`GET /api/v1/public/track/:reference?phone=…` requires both the reference and the last four digits of
the recipient phone. The response contains:

- reference, status, destination city, masked recipient name;
- promised time, ETA and a coarse latest position;
- status timeline.

It does **not** contain the recipient's full name, phone, street address, customer identity, driver
identity, vehicle plate or raw GPS history. Lookups are rate limited to 30/min/IP and return the same
`404` for an unknown reference and a wrong phone suffix.

## Transport and headers

- Caddy terminates TLS and sets HSTS automatically for real domains.
- Helmet on the API; explicit `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy` in
  Next.js and Caddy.
- CORS is an explicit allow-list from `CORS_ORIGINS`; credentials are not enabled.
- Request bodies are limited to 1 MB; malformed JSON gets a safe `400`.

## Input and data safety

- Zod validates every body, query and path parameter; unknown keys are stripped by the schemas.
- Kysely parameterises all SQL. No string interpolation of user input.
- Errors never include stack traces, SQL or provider payloads in production.
- Logs are structured JSON with a request id; passwords and tokens are never logged.

## Abuse and replay controls

| Control | Limit / behaviour |
| --- | --- |
| Login | 10 requests/min/IP |
| Public tracking | 30 requests/min/IP |
| General API | 600 requests/min/IP |
| Idempotency | `Idempotency-Key` scoped per user, payload hash checked, stored response replayed |
| Webhooks | HMAC-SHA256 over the raw body with constant-time comparison + unique provider event id |
| GPS events | unique `event_id`; duplicate ingest is a no-op |

## Known limitations (deliberate, documented)

- The demo stores tokens in `localStorage` because the API and web app are separate origins in local
  development. A production deployment should use `HttpOnly`, `Secure`, `SameSite=Lax` cookies with
  CSRF protection.
- Access tokens are not individually revocable before expiry; keep the TTL short or add a `jti`
  deny-list.
- OTP proof verification is a sandbox stub and must be replaced before real deliveries.
- The sandbox integrations do not call external services, so no third-party data leaves the stack.

## Verification

`apps/api/tests/security.test.ts` covers:

- customers blocked from fleet/warehouse/notification data;
- cross-customer shipment access denied;
- drivers blocked from other vehicles' positions;
- public tracking not leaking sensitive fields;
- unauthenticated access rejected on all business APIs;
- warehouse creation restricted to fleet admins;
- dead-letter retry restricted to fleet admins.

Auth-specific tests cover token rotation, reuse detection, logout revocation, disabled accounts and
password-hash non-exposure.
