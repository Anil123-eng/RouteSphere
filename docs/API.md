# API

Base path: `/api/v1`. All business endpoints require `Authorization: Bearer <accessToken>`.
Public exceptions: `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`,
`GET /public/track/:reference`, and `/webhooks/*` (HMAC-verified).

Interactive docs: `/api/docs`. Machine-readable spec: [`openapi.yaml`](openapi.yaml).
Postman: [`postman/RouteSphere.postman_collection.json`](postman/RouteSphere.postman_collection.json).

## Response envelopes

Success:

```json
{ "data": { }, "meta": { "page": 1, "pageSize": 20, "total": 7, "totalPages": 1 } }
```

`meta` is present on paginated collections only. `201` is used for creation, `204` for logout.

Error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": { "issues": [{ "path": "weightKg", "message": "Too small", "code": "too_small" }] },
    "requestId": "9f2c…"
  }
}
```

Error codes: `UNAUTHENTICATED`, `INVALID_TOKEN`, `ACCOUNT_DISABLED`, `FORBIDDEN`, `NOT_FOUND`,
`VALIDATION_ERROR`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE`, `CONFLICT`, `DUPLICATE`, `REFERENCE_ERROR`,
`CONSTRAINT_VIOLATION`, `CONCURRENT_UPDATE`, `RATE_LIMITED`, `INTERNAL_ERROR`, `ROUTE_NOT_FOUND`.

Every response carries `x-request-id`; the same id appears in logs and error bodies.

## Endpoints

### Auth

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | public | 10/min/IP; returns access + refresh tokens |
| POST | `/auth/refresh` | public | Rotates the pair; reuse revokes the family |
| POST | `/auth/logout` | public | Revokes the refresh token, `204` |
| GET | `/auth/me` | authenticated | Current user |
| GET | `/auth/users?role=&q=` | dispatcher, fleet admin, warehouse | Up to 100 active users |
| POST | `/auth/register` | fleet admin | Create staff/customer accounts |

### Shipments

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/shipments` | scoped | `page`, `pageSize`, `status`, `priority`, `q`, `delayed`, `from`, `to` |
| POST | `/shipments` | dispatcher, fleet admin | Creates stops + initial history |
| GET | `/shipments/analytics/summary` | ops roles | Counts, on-time rate, warehouse split |
| GET | `/shipments/:id` | scoped | Detail with stops, plan, proof, history |
| PATCH | `/shipments/:id` | dispatcher, fleet admin | Optimistic `version` required |
| POST | `/shipments/:id/assign` | dispatcher, fleet admin | Idempotent; transactional |
| POST | `/shipments/:id/status` | driver, dispatcher, fleet admin | State machine + `version` |
| POST | `/shipments/:id/cancel` | dispatcher, fleet admin | Reason ≥ 3 chars |
| POST | `/shipments/:id/proof` | driver, dispatcher, fleet admin | Idempotent; marks delivered |
| GET | `/shipments/:id/tracking?includeHistory=true` | scoped | Latest position, ETA, optional raw events |
| POST | `/shipments/:id/label` | dispatcher, fleet admin | Idempotent sandbox/real label |
| GET | `/public/track/:reference?phone=` | public | Privacy-limited tracking |

### Fleet

| Method | Path | Roles |
| --- | --- | --- |
| GET/POST | `/fleet/vehicles` | ops read; fleet admin create |
| PATCH | `/fleet/vehicles/:id` | fleet admin |
| GET/POST | `/fleet/drivers` | ops read; fleet admin create |
| PATCH | `/fleet/drivers/:id` | fleet admin, dispatcher |
| GET/POST | `/fleet/maintenance` | ops read; fleet admin, dispatcher create |
| PATCH | `/fleet/maintenance/:id/complete` | fleet admin, dispatcher |
| GET | `/fleet/overview` | ops |

### Warehouses

| Method | Path | Roles |
| --- | --- | --- |
| GET | `/warehouses` | ops |
| POST | `/warehouses` | fleet admin |
| GET | `/warehouses/:id` | ops |
| GET | `/warehouses/:id/overview` | ops |

### Routes

| Method | Path | Roles |
| --- | --- | --- |
| POST | `/routes/optimize` | dispatcher, fleet admin |
| GET | `/routes/:id` | scoped |

### Tracking proxy

| Method | Path | Roles |
| --- | --- | --- |
| GET | `/tracking/fleet-report` | ops |
| GET | `/tracking/vehicles/:vehicleId/position` | ops, assigned driver |
| GET | `/tracking/shipments/:id/eta` | scoped |

The API proxies to the FastAPI tracking service with `X-API-Key`, a timeout and a safe `503` when
the service is unavailable.

### Integrations and notifications

| Method | Path | Roles |
| --- | --- | --- |
| GET | `/integrations/status` | fleet admin |
| POST | `/integrations/geocode` | ops |
| GET | `/notifications` | dispatcher, fleet admin |
| GET | `/notifications/stats` | dispatcher, fleet admin |
| POST | `/notifications/:id/retry` | fleet admin |

### Platform

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health/live` | process liveness |
| GET | `/health/ready` | DB required, Redis reported |
| GET | `/metrics` | Prometheus text format |
| GET | `/api/openapi.yaml` | raw spec |
| GET | `/api/docs` | Swagger UI |
| POST | `/webhooks/notifications` | HMAC + timestamp + idempotent |

## Idempotency

Send `Idempotency-Key: <8–200 chars>` on `POST /shipments/:id/assign`, `/proof` and `/label`.

- The key is scoped to the authenticated user.
- Identical replay returns the original status and body.
- Same key with a different payload → `409 CONFLICT`.
- A concurrent duplicate while the first is in flight → `409 CONFLICT`.
- Failed requests release the key so the client can retry.

## Pagination

`page` defaults to 1, `pageSize` to 20 and is capped at 100. `meta.totalPages` is `0` for empty
results. Lists are ordered newest-first unless documented otherwise.

## Versioning and compatibility

- Breaking changes require `/api/v2`; the current surface is `/api/v1`.
- Additive fields are considered non-breaking.
- `shipments.version` is an optimistic lock; clients must send the version they last read and handle
  `409 CONFLICT` by reloading.

## Example

```bash
TOKEN=$(curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"dispatcher@routesphere.test","password":"Password123!"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.accessToken')

curl -s http://localhost:4000/api/v1/shipments?pageSize=5 \
  -H "authorization: Bearer $TOKEN"
```
