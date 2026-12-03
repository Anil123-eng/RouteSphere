# Integrations

RouteSphere talks to five external capabilities. Each has a deterministic sandbox so the demo runs
with no accounts, keys or network access, and each switches to a real HTTP provider when its URL is
configured. Sandbox responses are labelled in the payload (`provider: "sandbox-*"`) and in the UI.

| Capability | Client | Sandbox label | Env vars |
| --- | --- | --- | --- |
| Geocoding / route estimate | `integrations/maps.ts` | `sandbox-deterministic` | `MAPS_PROVIDER_URL`, `MAPS_PROVIDER_KEY` |
| Shipping labels | `integrations/labels.ts` | `sandbox-mock` | `LABEL_PROVIDER_URL`, `LABEL_PROVIDER_KEY` |
| Email/SMS/push delivery | `integrations/notifications.ts` | `sandbox-mock` | `NOTIFICATION_PROVIDER_URL`, `NOTIFICATION_PROVIDER_KEY` |
| Tracking service | `integrations/tracking.ts` | n/a (internal) | `TRACKING_SERVICE_URL`, `TRACKING_API_KEY` |
| Routing service | `integrations/routing.ts` | n/a (internal) | `ROUTING_SERVICE_URL`, `ROUTING_API_KEY` |

`GET /api/v1/integrations/status` reports which capabilities are `configured` versus sandbox.

## HTTP safety wrapper

Every external call goes through `integrations/http.ts`:

- `AbortSignal.timeout(INTEGRATION_TIMEOUT_MS)`, default 2.5 s;
- bounded retries (`INTEGRATION_MAX_RETRIES`, default 2) with exponential backoff (100 ms, 200 ms);
- retries only on timeouts, network errors, `429` and `5xx`;
- `4xx` is a permanent `PROVIDER_REJECTED` error, never retried;
- optional `Idempotency-Key` header;
- response bodies are truncated in error messages (200 chars) so logs stay safe.

## Geocoding sandbox

Without `MAPS_PROVIDER_URL`, an address is hashed into a stable coordinate inside the Bengaluru
bounding box. The same string always produces the same point, which keeps tests and demos
reproducible. Route estimates use haversine × 1.25 and a 32 km/h average.

With a provider URL:

```
GET  {MAPS_PROVIDER_URL}/geocode?address=…
POST {MAPS_PROVIDER_URL}/route   { from, to }
Authorization: Bearer {MAPS_PROVIDER_KEY}
```

Invalid coordinates from the provider are rejected with `BAD_PROVIDER_DATA`.

## Shipping labels

Sandbox returns carrier `RouteSphere Sandbox Logistics`, a tracking number derived from the shipment
reference, and a `.pdf` URL under `labels.sandbox.routesphere.local`. The shipment detail page labels
this as a sandbox provider.

Real provider:

```
POST {LABEL_PROVIDER_URL}/labels
Authorization: Bearer {LABEL_PROVIDER_KEY}
Idempotency-Key: label-{shipmentId}
```

Label creation is also idempotent at the API layer: the `Idempotency-Key` header is honoured and a
shipment can only have one active label.

## Notification delivery

Flow:

1. Business transaction inserts a row into `notifications` with a SHA-256 dedupe key and a
   transactionally consistent payload.
2. `publishNotification` adds a BullMQ job (`attempts: 5`, exponential backoff from 2 s).
3. The worker marks the row `sending`, increments attempts, calls the provider, then marks `sent` or
   `failed` with `next_attempt_at`.
4. Exhausted jobs are marked `dead_letter`, recorded in `job_failures`, and can be retried by a fleet
   admin from `/notifications`.
5. An outbox sweep republishes queued rows every 2 minutes, so a Redis outage cannot lose a
   notification.

Provider call:

```
POST {NOTIFICATION_PROVIDER_URL}/messages
Authorization: Bearer {NOTIFICATION_PROVIDER_KEY}
Idempotency-Key: {dedupeKey}
{ to, channel, template, payload }
```

## Webhooks

`POST /webhooks/notifications` receives delivery receipts from the notification provider.

- The raw body is captured before JSON parsing.
- `x-routesphere-signature` is verified as HMAC-SHA256 with `NOTIFICATION_WEBHOOK_SECRET` using a
  constant-time comparison. `sha256=` prefixes are accepted.
- Invalid signatures are stored with `signature_valid = false` and return `401`.
- `(provider, external_id)` is unique: a replay returns `200 { duplicate: true }` without applying
  the update twice.
- Valid events update the notification to `sent` or `failed`, inside a transaction with the event
  row.

```
x-routesphere-signature: sha256=<hex hmac of the raw body>
```

## Internal service calls

The Express API is the only caller of the Python services. It adds `x-api-key`, a timeout and one
retry, and maps failures to safe client errors:

| Upstream failure | API response |
| --- | --- |
| Tracking down | `503 TRACKING_UNAVAILABLE` |
| Routing down | `503 ROUTE_SERVICE_UNAVAILABLE` |
| Incomplete routing payload | `502 ROUTE_PROVIDER_ERROR` |
| Invalid geocode coordinates | `502 MAPS_PROVIDER_ERROR` |

Partial provider data is never persisted.

## What is intentionally not integrated

- No real map tiles; the frontend map is a schematic SVG projection.
- No object storage; proof photos are referenced by URL.
- OTP proof verification is a sandbox stub.
- No payment, customs or telematics provider.

These are listed in the UI and in [ASSESSMENTS.md](ASSESSMENTS.md) so reviewers can distinguish
implemented product behaviour from demo scaffolding.
