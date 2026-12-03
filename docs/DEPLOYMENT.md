# Deployment

## Topology

`docker-compose.yml` defines eight services on a private bridge network:

```
caddy ──▶ web (3000)
      ├─▶ api (4000) ──▶ postgres (5432)
      │                 └▶ redis (6379)
      ├─▶ tracking (8001) ──▶ postgres
      └─▶ routing (8002)

worker ──▶ redis + postgres
```

Only Caddy publishes host ports (`8080:80`, `8443:443`). Postgres and Redis are exposed for local
development (`55435`, `6380`); remove those mappings on a public host or firewall them.

## First deployment

```bash
git clone https://github.com/Anil123-eng/RouteSphere.git
cd RouteSphere
cp .env.example .env
# edit secrets: JWT_*, *_API_KEY, POSTGRES_PASSWORD, NOTIFICATION_WEBHOOK_SECRET
docker compose up -d --build
docker compose run --rm migrate
docker compose exec api node dist/db/seed.js   # demo only; skip for production
docker compose ps
```

Open `http://localhost:8080` (or the configured domain). Verify:

```bash
curl -fsS http://localhost:8080/health/live
curl -fsS http://localhost:8080/health/ready
docker compose exec api node -e "fetch('http://127.0.0.1:4000/health/ready').then(r=>r.text()).then(console.log)"
```

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `POSTGRES_USER/PASSWORD/DB` | yes | use a strong password outside the demo |
| `DATABASE_URL` | compose sets it | `postgres://user:pass@postgres:5432/db` |
| `REDIS_URL` | compose sets it | `redis://redis:6379` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | yes | ≥ 32 random characters, different values |
| `TRACKING_API_KEY`, `ROUTING_API_KEY`, `INTERNAL_API_KEY` | yes | rotate together with service env |
| `CORS_ORIGINS` | yes | comma-separated exact origins |
| `DOMAIN`, `ACME_EMAIL` | for TLS | Caddy uses them |
| `NEXT_PUBLIC_API_URL` | build arg | `/api/v1` behind Caddy |
| `MAPS_PROVIDER_*`, `LABEL_PROVIDER_*`, `NOTIFICATION_PROVIDER_*` | optional | empty = labelled sandbox |

Secrets are read from the environment; `.env` is git-ignored and `.env.example` contains only safe
placeholders. Generate secrets with `openssl rand -hex 32`.

## TLS and domains

`deploy/Caddyfile` uses `http://{$DOMAIN:localhost}` for local use. For a real domain:

1. point an A/AAAA record at the host;
2. change the site address to `{$DOMAIN}` (no `http://`);
3. set `DOMAIN` and `ACME_EMAIL`;
4. open ports 80 and 443; Caddy provisions and renews certificates automatically.

Caddy also sets gzip/zstd, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and strips
the `Server` header.

## Release procedure

1. CI green on `main` (API, web, e2e, Python, Docker build).
2. Back up: `./deploy/backup.sh ./backups`.
3. Pull the new image/tag and run migrations: `docker compose run --rm migrate`.
4. Roll the API: `docker compose up -d --no-deps api`; wait for `/health/ready`.
5. Roll the worker: `docker compose up -d --no-deps worker`.
6. Roll the web: `docker compose up -d --no-deps web`.
7. Smoke test login, shipment list, public tracking and `/api/docs`.
8. Watch error rate and `stale_positions` for 15 minutes.

Migrations are forward-only and checksum-verified. Never edit an applied migration.

## Rollback

Application rollback:

```bash
docker compose down
git checkout <previous-tag>
docker compose up -d --build
```

Database rollback: restore the last dump only if a migration is incompatible. Because migrations are
forward-only, prefer a corrective migration. Restore rehearsal:

```bash
gunzip -c backups/routesphere-<stamp>.sql.gz \
  | docker exec -i routesphere-postgres psql -U routesphere -d routesphere
```

## Backups

`deploy/backup.sh`:

- `pg_dump --clean --if-exists` inside the container;
- gzip level 9;
- keeps the last 14 files;
- prints the exact restore command.

Schedule it with cron or a systemd timer and copy backups off-host. A backup that has never been
restored is not a backup — rehearse quarterly.

## Observability

| Signal | Where |
| --- | --- |
| Liveness | `GET /health/live` |
| Readiness (DB, Redis) | `GET /health/ready` |
| Metrics | `GET /metrics` (Prometheus) |
| Structured logs | stdout, JSON, `requestId` on every line |
| Queue failures | `job_failures` table + `/notifications` |
| Tracking staleness | fleet report `stale_positions` |
| Python health | `GET /health/live`, `GET /health/ready` per service |

Suggested alerts: readiness failing for 2 min, 5xx rate > 2 %, `stale_positions` above 20 % of the
fleet for 10 min, dead-letter notifications > 0 for 15 min, p95 API latency > 1 s.

## CI/CD

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

| Job | Steps |
| --- | --- |
| `api` | npm ci, typecheck, lint, build, migrate, 69 Jest tests against Postgres + Redis services |
| `web` | typecheck, lint, 13 Vitest tests, production build |
| `e2e` | install Chromium, build, 4 Playwright smoke tests, upload report on failure |
| `python` | 12 tracking + 8 routing pytest tests |
| `docker` | compose validation and all four image builds |

The pipeline is the deployment gate. Image publishing/registry push and an automated deploy step are
intentionally left as the next step; the compose release procedure above is manual and reproducible.

## Production hardening checklist

- [ ] Managed PostgreSQL with automated backups and PITR.
- [ ] Managed Redis with persistence and auth.
- [ ] Object storage + signed URLs for proof photos.
- [ ] Real map, label and notification providers with their keys in a secret manager.
- [ ] HttpOnly cookie session instead of localStorage.
- [ ] Access-token deny-list for immediate revocation.
- [ ] WAF / DDoS protection in front of Caddy.
- [ ] Log aggregation and uptime checks.
- [ ] Load test the GPS ingest path at expected device count.
