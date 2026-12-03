# Operations runbook

On-call quick reference for the Docker deployment. Commands assume the repository root and the
default compose project name (`routesphere`).

## First 60 seconds

```bash
docker compose ps
curl -fsS http://localhost:8080/health/ready
docker compose logs --tail=100 api
docker compose logs --tail=100 worker
docker compose logs --tail=100 tracking
```

| Check | Healthy |
| --- | --- |
| `docker compose ps` | all services `Up`, health checks passing |
| `/health/live` | `{"status":"ok"}` |
| `/health/ready` | `{"status":"ready","checks":{"database":"ok","redis":"ok"}}` |
| `/metrics` | responds with Prometheus text |
| worker logs | `RouteSphere worker started`, no repeated job failures |

## Alerts and actions

### API readiness failing

1. `docker compose logs --tail=200 api`
2. `docker compose exec postgres pg_isready -U routesphere -d routesphere`
3. `docker compose exec redis redis-cli ping`
4. If Postgres is down, follow **Database down**.
5. If Redis is down, the API still serves most routes; restore Redis, then restart the worker.

### Database down or unreachable

1. `docker compose ps postgres`
2. `docker compose logs --tail=200 postgres`
3. Check disk: `docker system df`, host `df -h`.
4. Restart: `docker compose restart postgres`.
5. If the volume is corrupt, restore the latest backup (see **Restore**), then run migrations.

### Redis down / queue backlog

1. `docker compose exec redis redis-cli ping`
2. `docker compose restart redis worker`
3. Inspect backlog:
   ```sql
   SELECT status, count(*) FROM notifications GROUP BY status;
   SELECT * FROM job_failures WHERE status = 'open' ORDER BY created_at DESC LIMIT 20;
   ```
4. The outbox sweep republishes queued rows every 2 minutes. If it does not, restart the worker.
5. Dead letters: retry from `/notifications` (fleet admin) or:
   ```sql
   UPDATE notifications SET status='queued', attempts=0, last_error=NULL
    WHERE status='dead_letter' AND created_at > now() - interval '1 day';
   ```

### Stale fleet positions

Symptom: `stale_positions` is a large share of the fleet, or the map has not moved.

1. Confirm the tracking service: `curl -H "x-api-key: $TRACKING_API_KEY" http://localhost:8001/health/ready`.
2. Check recent ingest:
   ```sql
   SELECT max(recorded_at), max(received_at), count(*)
     FROM tracking_events
    WHERE received_at > now() - interval '15 minutes';
   ```
3. Compare with the projection:
   ```sql
   SELECT count(*) FILTER (WHERE recorded_at < now() - interval '10 minutes') AS stale,
          count(*) AS total
     FROM vehicle_positions;
   ```
4. If events arrive but the projection is old, check for anomaly flags:
   ```sql
   SELECT anomaly_reason, count(*) FROM tracking_events
    WHERE is_anomaly AND received_at > now() - interval '1 hour'
    GROUP BY anomaly_reason;
   ```
5. A device/SDK outage is an upstream issue: notify the device owner. Do not "fix" the projection by
   hand; history is the source of truth.

### High 5xx rate

1. `docker compose logs --tail=300 api | grep '"level":50'`
2. Look for `requestId` and the failing route.
3. Common causes: Postgres pool exhaustion, tracking/routing timeouts, provider outage.
4. If a provider is down, the API returns a safe 502/503; confirm the integration status:
   `curl http://localhost:8080/api/v1/integrations/status`.
5. Roll back the last release if the rate started immediately after a deploy.

### Disk pressure

1. `docker system df`
2. Prune unused images/build cache: `docker image prune -f && docker builder prune -f`.
3. Check Postgres size: `docker compose exec postgres du -sh /var/lib/postgresql/data`.
4. Move backups off-host and keep only 14 days.
5. Never delete the Postgres volume to reclaim space.

### Public tracking abuse

Symptom: `429` spikes or unusual lookup volume.

1. The public endpoint is limited to 30/min/IP; confirm the limiter is active.
2. Inspect logs for a single IP or reference pattern.
3. Block at Caddy or the edge WAF if needed.
4. Rotate nothing — the endpoint has no secret; the phone suffix is the privacy control.

### Suspected secret leak

1. Rotate `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TRACKING_API_KEY`, `ROUTING_API_KEY`,
   `INTERNAL_API_KEY`, `NOTIFICATION_WEBHOOK_SECRET` in `.env`.
2. Restart API, worker, tracking, routing and web.
3. Rotating the JWT secrets invalidates all sessions — expected.
4. Audit `refresh_tokens` for unusual families and revoke them:
   ```sql
   UPDATE refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL;
   ```

## Restore

```bash
ls -1t backups/routesphere-*.sql.gz | head
gunzip -c backups/routesphere-<stamp>.sql.gz \
  | docker exec -i routesphere-postgres psql -U routesphere -d routesphere
docker compose run --rm migrate
docker compose restart api worker
```

After restore, verify row counts and that `/health/ready` is green. Announce the restore window and
the data loss boundary (timestamp of the dump).

## Routine maintenance

| Task | Frequency | Command |
| --- | --- | --- |
| Backup | daily | `./deploy/backup.sh ./backups` |
| Restore rehearsal | quarterly | see above |
| Dependency audit | monthly | `npm audit --omit=dev`, `pip-audit` |
| Secret rotation | quarterly / on suspicion | see **Suspect secret leak** |
| Dead-letter review | weekly | `/notifications` |
| Index bloat check | monthly | `pg_stat_user_indexes` |

## Escalation

| Severity | Example | Response |
| --- | --- | --- |
| SEV-1 | data loss, auth bypass, full outage | page on-call + owner immediately |
| SEV-2 | stale fleet map, dispatch blocked, queue backlog | on-call within 15 min |
| SEV-3 | single provider degraded, non-critical UI bug | next business day |

Write an RCA for every SEV-1/SEV-2 using [INCIDENT-RCA.md](INCIDENT-RCA.md) as the template.
