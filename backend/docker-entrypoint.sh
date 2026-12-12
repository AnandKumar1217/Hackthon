#!/usr/bin/env sh
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[FLOODGUARD] Applying Alembic migrations (head)..."
  alembic upgrade head
fi

if [ "${SEED_DEMO_ON_BOOT:-false}" = "true" ] && [ "${ENVIRONMENT:-development}" != "production" ]; then
  echo "[FLOODGUARD] Seeding isolated Bengaluru demonstration scenario data..."
  python -m app.cli seed-demo
fi

exec uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --workers "${WEB_CONCURRENCY:-1}" \
  --timeout-graceful-shutdown "${GRACEFUL_SHUTDOWN_SECONDS:-15}" \
  --proxy-headers \
  --forwarded-allow-ips="${FORWARDED_ALLOW_IPS:-127.0.0.1}"
