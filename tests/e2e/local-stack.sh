#!/usr/bin/env bash
# A throwaway full Supabase stack on this machine for the signed-in
# assessment E2E (docs/ASSESSMENT-E2E.md). Never points at production:
# everything lives in $WORK and in local Docker containers.
#
#   tests/e2e/local-stack.sh up      # first time: init, start, migrate, secrets, env file
#   tests/e2e/local-stack.sh reset   # fresh database with every migration, secrets again
#   tests/e2e/local-stack.sh down    # stop the containers
#
# Needs Docker running and Node. WORK defaults to /tmp/jamy-e2e.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${WORK:-/tmp/jamy-e2e}"
APP_PORT="${APP_PORT:-3100}"
export DO_NOT_TRACK=1 SUPABASE_TELEMETRY_DISABLED=1
mkdir -p "$WORK"
SB="$WORK/node_modules/.bin/supabase"
[ -x "$SB" ] || (cd "$WORK" && npm init -y >/dev/null && npm i supabase@latest >/dev/null)
[ -f "$WORK/dispatch_secret" ] || node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("hex"))' > "$WORK/dispatch_secret"

sync_project() {
  mkdir -p "$WORK/sb" && cd "$WORK/sb"
  [ -d supabase ] || "$SB" init --force >/dev/null
  # the CLI writes config.jsonc (newer) or config.toml (older)
  sed -i -E "s#(\"site_url\": |site_url = )\"http://[^\"]*\"#\1\"http://localhost:$APP_PORT\"#" supabase/config.*
  # two-step sign-in with an app, as the hosted projects have it
  sed -i '/"totp": {/,/}/s/_enabled": false/_enabled": true/; /^\[auth.mfa.totp\]/,/^$/s/_enabled = false/_enabled = true/' supabase/config.*
  rm -rf supabase/migrations && mkdir -p supabase/migrations
  cp "$REPO"/supabase/migrations/*.sql supabase/migrations/
  # production has pg_cron; pg_net is a prerequisite of migration 0078 (docs/ASSESSMENT-STAGING.md)
  printf '%s\n' "create extension if not exists pg_cron;" "create extension if not exists pg_net;" \
    > supabase/migrations/00000000000000_local_extensions.sql
  cp "$REPO/supabase/local/seed.sql" supabase/seed.sql
}

after_migrations() {
  local psql=(psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -qtA -v ON_ERROR_STOP=1)
  "${psql[@]}" -c "select vault.create_secret('http://host.docker.internal:$APP_PORT/api/assessments/dispatch', 'assessment_dispatch_url')" \
    -c "select vault.create_secret('$(cat "$WORK/dispatch_secret")', 'assessment_dispatch_secret')" >/dev/null
  # pg_cron is created inside the migration run while its scheduler is already
  # up, and locally it can keep the job list it loaded part-way through.
  # Touching every job makes it reload. (Production has had pg_cron all along.)
  "${psql[@]}" -c "select count(cron.alter_job(jobid, active := true)) from cron.job" >/dev/null
  cd "$WORK/sb"
  eval "$("$SB" status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
  cat > "$WORK/env.e2e" <<EOF
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$ANON_KEY
SUPABASE_SECRET_KEY=$SERVICE_ROLE_KEY
NEXT_PUBLIC_SITE_URL=http://localhost:$APP_PORT
OPENROUTER_API_KEY=local-fake-key
OPENROUTER_BASE_URL=http://127.0.0.1:54399
OPENROUTER_MODEL=fake/assessor
AI_GENERATION_MODEL=mistralai/mistral-large-4-0
AI_EXTRACTION_MODEL=openai/gpt-6.1-terra
AI_FOLLOWUP_MODEL=xiaomi/mimo-v2.6-pro
CENTRE_TTS_FISH_API_KEY=local-fake-key
FISH_AUDIO_BASE_URL=http://127.0.0.1:54399
AUDIO_SEGMENT_CACHE=off
AI_STUDENT_PRIVACY=confirmed
ASSESSMENT_DISPATCH_SECRET=$(cat "$WORK/dispatch_secret")
ASSESSMENT_HEAD_START=off
TELEGRAM_API_BASE=http://127.0.0.1:8081
TELEGRAM_BOT_TOKEN=1000001:local-fake-token-local-fake
TELEGRAM_BOT_USERNAME=jamy_local_bot
TELEGRAM_WEBHOOK_SECRET=local-webhook-secret-local-webhook-secret
EOF
  echo "ready: env file $WORK/env.e2e"
}

case "${1:-}" in
  up)
    sync_project
    "$SB" start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,mailpit,postgres-meta
    after_migrations ;;
  reset)
    sync_project
    "$SB" db reset --local
    after_migrations ;;
  down)
    cd "$WORK/sb" && "$SB" stop ;;
  *) echo "usage: $0 up|reset|down" >&2; exit 2 ;;
esac
