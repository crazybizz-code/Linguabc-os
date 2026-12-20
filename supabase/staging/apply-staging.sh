#!/usr/bin/env bash
# =============================================================================
# apply-staging.sh: apply the pinned migrations to Jamy STAGING only.
#
# Target:  Supabase project lgpxwpbaygwlaakajofb (Jamy Staging). Nothing else.
# Runbook: docs/STAGING-MIGRATION-RUNBOOK.md
#
# What it does
#   * Never drops, recreates or resets a database. It runs no DROP DATABASE,
#     db reset or db push. The only statements it sends are the pinned
#     migration and rollback files, plus its own ledger rows.
#   * Never writes Supabase's migration history
#     (supabase_migrations.schema_migrations). Its records are:
#       - _runbook.applied, a private ledger in the staging database;
#       - a log file on this computer.
#   * Checks the target before any write:
#       - client side: the host and user must name project lgpxwpbaygwlaakajofb,
#         and the production ref is refused;
#       - server side: the database must hold this script's staging marker
#         (comment on schema _runbook). A one-time "bootstrap" sets the
#         marker, and it refuses to run unless the public schema is empty.
#         Every write transaction checks the marker again.
#   * Checks every pinned file's sha256 before it writes anything. Files are
#     read with "git show <commit>:<path>", so Windows line-ending settings
#     cannot change them.
#   * Runs one file per transaction, with its ledger row in the SAME
#     transaction (psql -1). A file that fails leaves no ledger row.
#   * Stops at the first failure.
#   * Asks for the password at a hidden prompt, keeps it only in this
#     process's environment and never writes it to the log.
#
# Usage (Git Bash on Windows, or any bash with psql 13+ and git)
#   bash supabase/staging/apply-staging.sh check                 read-only status
#   bash supabase/staging/apply-staging.sh bootstrap             one time: ledger + marker
#   bash supabase/staging/apply-staging.sh apply --through 0077  74-file baseline
#   bash supabase/staging/apply-staging.sh apply --through 0078
#   bash supabase/staging/apply-staging.sh apply --through 0079
#   bash supabase/staging/apply-staging.sh rollback 0079         then: rollback 0078
#
# Connection (environment variables; no connection strings, no passwords):
#   STAGING_PGHOST      db.lgpxwpbaygwlaakajofb.supabase.co (direct), or the
#                       session pooler host <region>.pooler.supabase.com
#   STAGING_PGPORT      5432 (default; direct, or the session pooler)
#   STAGING_PGUSER      postgres (direct) or postgres.lgpxwpbaygwlaakajofb (pooler)
#   STAGING_PGDATABASE  postgres (default)
#   STAGING_PGSSLROOTCERT  optional path to Supabase's CA certificate. When
#                       given, TLS is verify-full; otherwise it is require.
#   STAGING_LOG_DIR     optional; default $HOME/jamy-staging-logs
# =============================================================================
set -Eeuo pipefail
umask 077

STAGING_REF=lgpxwpbaygwlaakajofb
PRODUCTION_REF=qycffcuuavtlojkxrkiz
MARKER="jamy-staging:${STAGING_REF}"
LOCK_KEY=731020001                                   # advisory lock: one runner at a time
BASE_COMMIT=c0408c18b3395e527b5874f8f06711d6c9f1a2fd # main: 0001-0077
PR_COMMIT=0514889cc80686baeb9b7f85d2b862c3db2a6d7c   # PR #61 head: 0078, 0079, rollbacks

# "file sha256", in apply order. 0029, 0030 and 0033 are deliberately absent.
BASELINE=(
  "0001_core_schema.sql fffb574a63258a7fe567f5fc622dfa20d46fad97a999beed49a98b1be4d53e13"
  "0002_access_control.sql 99e983be0b73f0a490b5b9450adf5d9d8ad3b8c0e34a199d1b032d97c8684126"
  "0003_server_functions.sql 7718297984df380f4270631315622ee5e339a8b61699f3c38be2c528868553fa"
  "0004_views.sql b81fad763ce8004b3736aedad4ed674a3d1b2001010fba97945932cb440f8ff8"
  "0005_profile_phone_login.sql f6dd2f256afdca64a19a5467baeb23c53c52e78b6fc2f79751a19887ef1f9f8f"
  "0006_invite_preview.sql f858679fe42062ac0d4ff1cd4606b024af013125dc38ef709298e644dbbb1a86"
  "0007_workspace_rpcs.sql 081acbdbf4492d44fbc8dd643bd5c00682d20ccf1c5c27f39ea8bf6dd63183ff"
  "0008_first_invoice_due_date.sql 20e681ccce70402d331eecc62c348a8b828ad325f47f1dac758557e90c98a060"
  "0009_profile_locale.sql a1cdcc83ef8e4f3562e5ffd820cf79c29aaeb4fa836f49bd5876647b6695d46c"
  "0010_portal_helpers.sql 06996d47dca0878e342a359eeff6d06b3a509cacc40c01dfd54b6be52c372c0d"
  "0011_mock_sessions.sql 773960da5df761b1682cbf2f1f6231f87a7247ec543bc204a684185eeda4de17"
  "0012_library.sql a40cf3e9da41f469a1021d5e7850eab33b5c45e520303404586bc6e6247c6d97"
  "0013_homework_grading.sql 488202f1dacbb3cd1da9245404dbb7d61369ef01a175a1fcb43fb60076dd7600"
  "0014_custom_assignments.sql eb72b5383c44a00f1d8e813c14edda99b422b4ff84e36130da28f3a93eb98989"
  "0015_ai_usage.sql 4d1401b6ae1a5e33e0616d028b4f207fb30abbd6178aadd2de3b89dc474e1bf8"
  "0016_ielts_questions.sql 8568753599c1dacd8413134c6d0d15a7e23370efb6e1419bb1f195ed834900e2"
  "0017_listening_audio.sql 8366e964983e2d7fdcbd29dd9cafaf731905149a283c3522897638d919e9480c"
  "0018_library_tests.sql c6ac15011ef31ae6def6316fcbf793696e92701142a6ea65df3a54e257cca358"
  "0019_online_mocks.sql 5ca8525f7aac7df4c20fcc9c6b3c48a2e2955b8ab4fc236f3de71261c837d688"
  "0020_mock_lockdown.sql 0d4d02bc8ff653ed23d5c6d9895f447ea621437de426f97cba82810ee4bfc7a7"
  "0021_live_notifications.sql 95056972ce9a1a91f4f8d578d52f51f7ef2334c7d46eff50388ac28554b0bfd7"
  "0022_notifications.sql 0eab9c4407368dfc5294de1fe582801213237d2142517ea3221953d9bc51ca38"
  "0023_invite_expiry.sql 78c6e135f4715104a7d60a7e8de0418ccc7b6ccc71f0df9af75879f81a0f4c0d"
  "0024_answer_key_scope.sql de6370de6605c93aa929b8fb4e4538a4c3c5862c84d6027df8f299b6c396aad8"
  "0025_library_podcasts.sql 62f91129392bf62fb1591a6129d16c3a0c60a56388f442d8fcfe34b698720ee3"
  "0026_payment_reminders.sql 290927273879dff0ded7030939b9f43d1b95f75ca1f2bf66755cefbfc2bdebfc"
  "0027_center_report.sql dcc4d9d52fa0177c72d26396ccbc82ba748a810d0f50c25759c3d04db6eeb30f"
  "0028_practice.sql 341755f6e3ccb524364e3693f8bc2cef18a1ef591af149132cf4ce0e4ce25df0"
  "0031_telegram_parents.sql 13e12c87ae6b5b30dc5d4b39169cef75bbc3d655fb6c3a7e3342c26165f56bd7"
  "0032_telegram_views.sql 1bf4e9172086417514e6879fddda7dc4d4baee8ab896c4669c43b1ffba7565e9"
  "0034_expenses.sql c15a3b88b17355b4fbc46873e5261ad691a69dc6e93a38152dce3068733c6e29"
  "0035_admin_operations.sql 8e8eed0d2e9978a1e1f4b107caa9256c0480e4ac12d25ee5cfb34d9aa0e26733"
  "0036_mentor_kpis.sql 38c941e713c7b63c1c0a224b8f940fb2cd69bebd679bb85b7c76319aad2d5856"
  "0037_mentor_mock_scheduling.sql aaac76e5aea9b543797e292cdeb148cf00d772dfae7d248782b0b05074f1ae1c"
  "0038_centre_settings.sql 5b1a88f627399d297ad62fc20d7be7427f7003b0d02012eaecd337432abfa6e7"
  "0039_telegram_queue_health.sql 930633d21cd54ae7d607d89456c90f74f51526e1f1c61b22ffbf453b419ccee7"
  "0040_rolling_lessons.sql d495b9822f8d41f3595ac572e81fa22703692e6053b74f5fd1fe652432528fa1"
  "0041_invoice_void_reason.sql ed4942c0285096fcacc5b9c8b6ee4964c8d2b637ca326946b714744577a45c77"
  "0042_auto_billing.sql 2a1b5e20ef1c270cc34b2db1ef4fbed8a93109884839ff86d93b1bb5269c5e51"
  "0043_enroll_reactivates.sql 67a228520a02935273b583b6eab9f03188bbccf9ae5251c6f7eb0221d3e4e98a"
  "0044_leads.sql 89e3d2f8ecc55c86e07655420af135c33c724b0e14cbaa79b49e42986f175783"
  "0045_fee_changes.sql b4f6adb367b1c707f3398797f64926d29be4489e43900a5ed5b5a299465b9ae5"
  "0046_import_students.sql dde5baa04db72e2d4cc661a1c25d0a87c4342d7b9730bd7ec1e78858ab83d4d2"
  "0047_group_attendance.sql de64804d971a522b0f14d2cb4c056e9dfd73f8160fe56c8ee14c681b0f4673d4"
  "0048_invoice_credits.sql 41845ea4a1f3f3282b684ac7680820950ce31af6a47eaf3c75e6aeb39e9cde02"
  "0049_payroll.sql 65f5094f9343a712138949a9a22cbe0d06fc06ff447ad0df557de3054883986e"
  "0050_billing_plans.sql 258e6cdb6b5d35a6cb1c70014f724b6abc54d0269e6bca89228de933d596960b"
  "0051_lead_reminders.sql b1c9b8aff4c9078d514fc399ae7061caac1ab7fd23a91fd9043d6e0daa0e350c"
  "0052_gamification.sql 15b9433b933b21ccf345c561d4a6de38748076cbd0d939250bce766656952e33"
  "0053_discount_rules.sql 8023b02b52c3ac6b13cecab5a1cf90cc9f37eed61e1e87d9e22e09862d32eb15"
  "0054_import_groups.sql 28b287d91a3957ba6aae1fcfef30b76c2229220863d0551b31bad3fbf24f2be2"
  "0055_multilevel_mocks.sql b9005a74aec1fcacba6c3697452e8c7937585f252917588b91fa91bbe8163630"
  "0056_weekly_report.sql 33daa57e42b7c1cd4e2d02ec74e7bc479e6306a6adc06de1e0202c1e677c1a65"
  "0057_streaks.sql a6fc4947b169598d975783dea22ab04930f3ccb8525d8f174c2f53bdf3149ae6"
  "0058_coin_prizes.sql 332da9e408a40771ded76b887df021f398a37ec8a4204eb1f379638e55ff6dfc"
  "0059_ai_feedback.sql 4436eebd299b0d792476bf8b9d21cb05f26ab53b0b2c6d904078032db807af8b"
  "0060_speaking_homework.sql 63ae2bfc8a8c878f3d83e9998c935064b1f7ebea5f6e1fa94d1aa20d594c4d7e"
  "0061_review_pending.sql 05b1c748d082f4297cc67eb98860620ce99ced85fc024213b0254b688199b0a6"
  "0062_at_risk.sql 62c226899ec7dc3dd9bbbb0ed89ea22214c967a0378497f6f22c16db96bc4cce"
  "0063_tg_plan_labels.sql ad894bff08d8637eb296133e2444140d84ee24502a00995bd297ca066bded1b8"
  "0064_leaving.sql 6f2e579e638d9c4c709ccd86c094857c652baaefb195938fd9d550af2b8ada41"
  "0065_group_economics.sql 15542988483f0e096de3a13694eb7ca29c87d96e7af76892d08a6955554c3b36"
  "0066_payme.sql cce5e9ea4206498782756ba2529fb1f03682cbc09e167814dfc4bfe9735afc59"
  "0067_tg_payme_link.sql 8aa5c00f7a952e9ec461703a61ac1d5888ccb9d4ad88691dd3cd97bf03602087"
  "0068_transfer_plans.sql 74ff0d8ce7fc518444885b25b13764383fb89f540d4ed9acb56fd73d1c338778"
  "0069_parent_messages.sql 46a44bd9eb371a647bcf7d2757b49c304c722cb5dfcb151f9ea8a6f68f3a77eb"
  "0070_teacher_comments_activity.sql 31702b2888719ff9d30a5fd6b9e8315f291d36aba901a8727b17cbb1ef2e947e"
  "0071_tighten_new_table_grants.sql d9b959b587d7c377d988860821f0994c3f9f3c2f47daa19e39f58c5928338803"
  "0072_telegram_locale.sql 4511d123c58f363675645e15b4530a5e6f83d34469e4a307d0e0a75307e163e2"
  "0073_online_payments_off.sql 79f550c34506c3a1220ca2288f3dffd67699e9d666534a2c43fb36ce7389b929"
  "0074_uptime_check.sql d6a105a18e10b65521b37eed3395df1e289cbaca0e2e7502e5eed026e5df9f64"
  "0075_mfa_enforced.sql 7272caa4c173817c8fe072f0e6ef68a332b43790f0dacec4ff4ff91a0a13d300"
  "0076_support_bot.sql 5437f94f472195e6b0db189abd702e4ee92c7b72809a6f394d1068b4eb75a707"
  "0077_support_ack_10min.sql 887e09dd1fc7d221ef84d277840476def7071f780d3083ab3c029521236acbab"
)
FORWARD=(
  "0078_assessment_engine.sql 8156658c769c8204f075b68d0ef829a632bf629ef9e27dc68d71194d727b5bf7"
  "0079_active_role_and_academic_permissions.sql 974bb6fb253eb1409fd0246be423f503718512c07fcf87023c7e92eb92d7bcbd"
)
ROLLBACKS=(
  "0078_assessment_engine.down.sql 77fcf0b4fe3390926296cec466b2b873eee26ef78ab98ac70d4e94d427cb9d5f"
  "0079_active_role_and_academic_permissions.down.sql c7824aa4ed2413571c6a8aa1b4f58de5f9bc35ee53474b29ca3eee60f651ddc2"
)

# ----------------------------------------------------------------- helpers
die() { echo "STOP: $*" >&2; [ -n "${LOG:-}" ] && echo "$(date -u +%FT%TZ) STOP: $*" >> "$LOG"; exit 1; }
log() { echo "$*"; [ -n "${LOG:-}" ] && echo "$(date -u +%FT%TZ) $*" >> "$LOG"; return 0; }
usage() { sed -n '/^# Usage/,/^# Connection/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 2; }
now() { date +%s; }

MODE=${1:-}; shift || true
THROUGH=""; RB_TARGET=""
case "$MODE" in
  check|bootstrap) [ $# -eq 0 ] || usage ;;
  apply)    [ "${1:-}" = "--through" ] && [ -n "${2:-}" ] && [ $# -eq 2 ] || usage; THROUGH=$2
            [[ "$THROUGH" =~ ^(0077|0078|0079)$ ]] || die "--through must be 0077, 0078 or 0079" ;;
  rollback) [ $# -eq 1 ] || usage; RB_TARGET=$1
            [[ "$RB_TARGET" =~ ^(0078|0079)$ ]] || die "rollback takes 0079 or 0078 (0079 first)" ;;
  *) usage ;;
esac

# ----------------------------------------------------------------- tools
command -v git >/dev/null || die "git not found"
command -v psql >/dev/null || die "psql not found (add PostgreSQL's bin folder to PATH)"
command -v sha256sum >/dev/null || die "sha256sum not found (use Git Bash)"
PSQL_MAJOR=$(psql --version | tr -d '\r' | sed -E 's/.* ([0-9]+)(\.[0-9]+)*.*/\1/')
[[ "$PSQL_MAJOR" =~ ^[0-9]+$ ]] && [ "$PSQL_MAJOR" -ge 13 ] || die "psql 13 or newer needed (found: $(psql --version | tr -d '\r'))"

# ----------------------------------------------------------------- connection (no URIs, no stray PG* settings)
for v in $(compgen -e | grep -E '^PG' || true); do unset "$v"; done   # PGHOSTADDR/PGSERVICE etc. cannot redirect us
HOST=$(printf '%s' "${STAGING_PGHOST:-}" | tr 'A-Z' 'a-z')
PORT=${STAGING_PGPORT:-5432}
USER_=${STAGING_PGUSER:-}
DBNAME=${STAGING_PGDATABASE:-postgres}
[ -n "$HOST" ] && [ -n "$USER_" ] || die "set STAGING_PGHOST and STAGING_PGUSER (see the header)"
for x in "$HOST" "$USER_" "$DBNAME" "$PORT"; do
  [[ "$x" =~ [[:space:]=/@:\?] ]] && die "connection values must be plain names, not connection strings"
done
[[ "$PORT" =~ ^[0-9]+$ ]] || die "STAGING_PGPORT must be a number"
case "$HOST $USER_ $DBNAME" in *"$PRODUCTION_REF"*) die "the PRODUCTION project ref appears in the connection settings";; esac
if [ "$HOST" = "db.${STAGING_REF}.supabase.co" ]; then
  [ "$USER_" = "postgres" ] || die "direct connection: user must be postgres"
elif [[ "$HOST" =~ ^[a-z0-9-]+\.pooler\.supabase\.com$ ]]; then
  [ "$USER_" = "postgres.${STAGING_REF}" ] || die "pooler connection: user must be postgres.${STAGING_REF}"
  [ "$PORT" = 5432 ] || die "use the session pooler (port 5432), not the transaction pooler"
else
  die "host must be db.${STAGING_REF}.supabase.co or a *.pooler.supabase.com session pooler"
fi
export PGHOST="$HOST" PGPORT="$PORT" PGUSER="$USER_" PGDATABASE="$DBNAME"
export PGAPPNAME="jamy-staging-runbook" PGCONNECT_TIMEOUT=20 PGCLIENTENCODING=UTF8
if [ -n "${STAGING_PGSSLROOTCERT:-}" ]; then
  [ -f "$STAGING_PGSSLROOTCERT" ] || die "STAGING_PGSSLROOTCERT does not exist"
  export PGSSLMODE=verify-full PGSSLROOTCERT="$STAGING_PGSSLROOTCERT"
else
  export PGSSLMODE=require
fi

# ----------------------------------------------------------------- log
LOG_DIR=${STAGING_LOG_DIR:-$HOME/jamy-staging-logs}
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/apply-staging-$(date -u +%Y%m%dT%H%M%SZ)-$MODE.log"
: > "$LOG"
log "mode=$MODE through=${THROUGH:--} rollback=${RB_TARGET:--} host=$PGHOST port=$PGPORT user=$PGUSER db=$PGDATABASE sslmode=$PGSSLMODE psql=$PSQL_MAJOR"

# ----------------------------------------------------------------- pinned files: export from git, check sha256
REPO=$(git -C "$(dirname "$0")" rev-parse --show-toplevel) || die "run from inside the repository"
for c in "$BASE_COMMIT" "$PR_COMMIT"; do
  git -C "$REPO" cat-file -e "$c^{commit}" 2>/dev/null || die "commit $c not found locally: git fetch origin $c"
done
TMP=$(mktemp -d)
cleanup() { rm -rf "$TMP"; unset PGPASSWORD; }
trap cleanup EXIT
mkdir -p "$TMP/f"
export_file() {  # export_file <commit> <repo path> <name> <sha>
  git -C "$REPO" show "$1:$2" > "$TMP/f/$3" || die "cannot read $2 at $1"
  local got; got=$(sha256sum "$TMP/f/$3" | cut -c1-64)
  [ "$got" = "$4" ] || die "checksum mismatch for $3 (expected $4, got $got)"
}
for e in "${BASELINE[@]}"; do set -- $e; export_file "$BASE_COMMIT" "supabase/migrations/$1" "$1" "$2"; done
for e in "${FORWARD[@]}";  do set -- $e; export_file "$PR_COMMIT"   "supabase/migrations/$1" "$1" "$2"; done
for e in "${ROLLBACKS[@]}"; do set -- $e; export_file "$PR_COMMIT"  "supabase/rollback/$1"   "$1" "$2"; done
[ "${#BASELINE[@]}" -eq 74 ] || die "manifest must hold 74 baseline files"
log "checksums: all $(( ${#BASELINE[@]} + ${#FORWARD[@]} + ${#ROLLBACKS[@]} )) pinned files match"

# ----------------------------------------------------------------- password (hidden; never logged)
printf 'Password for %s (input hidden): ' "$PGUSER" >&2
IFS= read -rs PGPASSWORD; echo >&2
[ -n "$PGPASSWORD" ] || die "empty password"
export PGPASSWORD

# psql wrappers. -X: no psqlrc; -w: never prompt; tr: Windows psql prints CRLF.
ro() { psql -X -w -qtA -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -c "$1" 2>&1 | tr -d '\r'; return "${PIPESTATUS[0]}"; }

# ----------------------------------------------------------------- server-side target check (read-only)
INFO=$(ro "select current_database() || '|' || current_user || '|' || current_setting('server_version_num')
  || '|' || (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r','p','v','m','f'))
  || '|' || (select count(*) from pg_namespace where nspname in ('auth','storage'))
  || '|' || coalesce((select obj_description(oid, 'pg_namespace') from pg_namespace where nspname = '_runbook'), '<none>')
  || '|' || (to_regclass('_runbook.applied') is not null)") || die "could not connect or query: $INFO"
IFS='|' read -r S_DB S_USER S_VER S_PUBLIC S_SUPA S_MARKER S_LEDGER <<< "$INFO"
log "server: db=$S_DB user=$S_USER server_version_num=$S_VER public_relations=$S_PUBLIC supabase_schemas=$S_SUPA marker=$S_MARKER ledger=$S_LEDGER"
[ "$S_SUPA" = 2 ] || die "auth/storage schemas missing: this is not a Supabase project database"
[ "$S_VER" -ge 150000 ] || die "server older than Postgres 15"

if [ "$S_MARKER" = "<none>" ]; then
  if [ "$MODE" = check ]; then log "not bootstrapped yet (no _runbook schema); public relations: $S_PUBLIC"; exit 0; fi
  [ "$MODE" = bootstrap ] || die "no staging marker: run 'bootstrap' first"
  [ "$S_PUBLIC" = 0 ] || die "public schema is not empty ($S_PUBLIC relations): refusing to bootstrap. Is this really a fresh staging project?"
else
  [ "$S_MARKER" = "$MARKER" ] || die "wrong marker on _runbook ('$S_MARKER'): this is not the staging database this script prepared"
  [ "$S_LEDGER" = true ] || die "_runbook.applied is missing"
  [ "$MODE" = bootstrap ] && die "already bootstrapped"
fi

confirm() {  # the operator types the staging ref
  printf '%s\nType the staging project ref to continue: ' "$1" >&2
  local a; IFS= read -r a
  [ "$a" = "$STAGING_REF" ] || die "not confirmed"
  log "confirmed by operator"
}

# ----------------------------------------------------------------- bootstrap
if [ "$MODE" = bootstrap ]; then
  confirm "Create schema _runbook (ledger + staging marker) on $PGHOST / $PGDATABASE."
  cat > "$TMP/bootstrap.sql" <<SQL
set local lock_timeout = '30s';
select pg_advisory_xact_lock($LOCK_KEY);
do \$b\$ begin
  if exists (select 1 from pg_namespace where nspname = '_runbook') then raise exception 'already bootstrapped'; end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r','p','v','m','f')) then
    raise exception 'public schema is not empty: refusing to bootstrap';
  end if;
end \$b\$;
create schema _runbook;
comment on schema _runbook is '$MARKER';
create table _runbook.applied (
  seq         bigserial primary key,
  migration   text not null,
  action      text not null check (action in ('apply', 'rollback')),
  file        text not null,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}\$'),
  git_commit  text not null,
  applied_by  text not null default current_user,
  applied_at  timestamptz not null default clock_timestamp()
);
revoke all on schema _runbook from public;
revoke all on all tables in schema _runbook from public;
revoke all on all sequences in schema _runbook from public;
do \$r\$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema _runbook from %I', r);
      execute format('revoke all on all tables in schema _runbook from %I', r);
      execute format('revoke all on all sequences in schema _runbook from %I', r);
    end if;
  end loop;
end \$r\$;
SQL
  OUT=$(psql -X -w -q -1 -v ON_ERROR_STOP=1 -f "$TMP/bootstrap.sql" 2>&1 | tr -d '\r') || { log "$OUT"; die "bootstrap failed; nothing was created"; }
  log "bootstrap: _runbook.applied created, marker set to $MARKER"
  exit 0
fi

# ----------------------------------------------------------------- ledger state
# Net state per migration = action of its last ledger row.
STATE=$(ro "select migration || '|' || action || '|' || sha256 from (
  select distinct on (migration) migration, action, sha256 from _runbook.applied order by migration, seq desc) s order by 1") \
  || die "cannot read ledger: $STATE"
declare -A NET=() NETSHA=()
while IFS='|' read -r m a s; do [ -n "$m" ] && NET[$m]=$a && NETSHA[$m]=$s; done <<< "$STATE"

ORDER=("${BASELINE[@]}" "${FORWARD[@]}")
mig_of() { printf '%s' "${1%.sql}"; }        # 0078_assessment_engine.sql -> 0078_assessment_engine

# Consistency: applied entries form a prefix of ORDER, with the pinned sha.
seen_gap=""; APPLIED_N=0
for e in "${ORDER[@]}"; do
  set -- $e; m=$(mig_of "$1")
  if [ "${NET[$m]:-}" = apply ]; then
    [ -z "$seen_gap" ] || die "ledger has $m applied after unapplied $seen_gap: out of order, stop and investigate"
    [ "${NETSHA[$m]}" = "$2" ] || die "ledger sha for $m differs from the pinned file"
    APPLIED_N=$((APPLIED_N + 1))
  else
    seen_gap=${seen_gap:-$m}
  fi
done
for m in "${!NET[@]}"; do
  found=""; for e in "${ORDER[@]}"; do set -- $e; [ "$(mig_of "$1")" = "$m" ] && found=1; done
  [ -n "$found" ] || die "ledger holds an unknown migration '$m'"
done
log "ledger: $APPLIED_N of ${#ORDER[@]} applied${seen_gap:+; next pending: $seen_gap}"

if [ "$MODE" = check ]; then
  log "extensions: $(ro "select string_agg(extname || ' ' || extversion, ', ' order by extname) from pg_extension")"
  CRON=$(ro "select coalesce(string_agg(jobname || ' [' || schedule || '] ' || case when active then 'active' else 'inactive' end, '; ' order by jobname), '<none>') from cron.job") || CRON="pg_cron not installed"
  log "cron jobs: $CRON"
  log "last ledger rows:"; ro "select seq || ' ' || action || ' ' || file || ' ' || left(sha256, 12) || ' ' || applied_at from _runbook.applied order by seq desc limit 5" | while read -r l; do log "  $l"; done
  log "check finished (read-only)"; exit 0
fi

# ----------------------------------------------------------------- one migration step, one transaction
SEQ_STEP=0
step() {  # step <action apply|rollback> <file> <sha> <commit> <migration> <requires_applied> <requires_not_applied>
  local action=$1 file=$2 sha=$3 commit=$4 mig=$5 req=$6 forbid=$7 t0 rc out
  SEQ_STEP=$((SEQ_STEP + 1)); t0=$(now)
  out=$(psql -X -w -q -1 -v ON_ERROR_STOP=1 \
        -v rb_mig="$mig" -v rb_action="$action" -v rb_file="$file" -v rb_sha="$sha" -v rb_commit="$commit" \
        -v rb_req="$req" -v rb_forbid="$forbid" \
        -f "$TMP/pre.sql" -f "$TMP/f/$file" -f "$TMP/post.sql" 2>&1 | tr -d '\r'; exit "${PIPESTATUS[0]}") && rc=0 || rc=$?
  [ -n "$out" ] && printf '%s\n' "$out" | sed 's/^/    psql: /' >> "$LOG"
  if [ $rc -eq 0 ]; then
    log "ok      #$SEQ_STEP $action $file sha=${sha:0:12} $(( $(now) - t0 ))s"
  else
    printf '%s\n' "$out" >&2
    log "FAILED  #$SEQ_STEP $action $file (psql exit $rc): the transaction rolled back, no ledger row was written"
    die "stopped at the first failure"
  fi
}
cat > "$TMP/pre.sql" <<SQL
set local lock_timeout = '30s';
set local statement_timeout = 0;
select pg_advisory_xact_lock($LOCK_KEY);
select set_config('runbook.mig', :'rb_mig', true), set_config('runbook.action', :'rb_action', true),
       set_config('runbook.req', :'rb_req', true), set_config('runbook.forbid', :'rb_forbid', true);
do \$g\$
declare v_last text; v_mig text := current_setting('runbook.mig'); v_act text := current_setting('runbook.action');
        v_req text := current_setting('runbook.req'); v_forbid text := current_setting('runbook.forbid');
begin
  if coalesce((select obj_description(oid, 'pg_namespace') from pg_namespace where nspname = '_runbook'), '') <> '$MARKER' then
    raise exception 'staging marker missing or wrong: refusing to write';
  end if;
  select action into v_last from _runbook.applied where migration = v_mig order by seq desc limit 1;
  if v_act = 'apply' and v_last = 'apply' then raise exception '% is already applied', v_mig; end if;
  if v_act = 'rollback' and v_last is distinct from 'apply' then raise exception '% is not applied', v_mig; end if;
  if v_req <> '' and (select action from _runbook.applied where migration = v_req order by seq desc limit 1) is distinct from 'apply' then
    raise exception '% needs % applied first', v_mig, v_req;
  end if;
  if v_forbid <> '' and (select action from _runbook.applied where migration = v_forbid order by seq desc limit 1) = 'apply' then
    raise exception '% must be rolled back before %', v_forbid, v_mig;
  end if;
end \$g\$;
SQL
cat > "$TMP/post.sql" <<'SQL'
insert into _runbook.applied (migration, action, file, sha256, git_commit)
values (:'rb_mig', :'rb_action', :'rb_file', :'rb_sha', :'rb_commit');
SQL

# ----------------------------------------------------------------- apply
if [ "$MODE" = apply ]; then
  case $THROUGH in 0077) LAST=74;; 0078) LAST=75;; 0079) LAST=76;; esac
  PLAN=(); prev=""
  for i in $(seq 0 $((LAST - 1))); do
    set -- ${ORDER[$i]}; m=$(mig_of "$1")
    [ "${NET[$m]:-}" = apply ] || PLAN+=("$1 $2 $m $prev")
    prev=$m
  done
  [ ${#PLAN[@]} -gt 0 ] || { log "nothing to apply: everything through $THROUGH is already applied"; exit 0; }
  set -- ${PLAN[0]}; first=$1; set -- ${PLAN[$(( ${#PLAN[@]} - 1 ))]}; last=$1
  confirm "Apply ${#PLAN[@]} file(s) to STAGING $PGHOST: $first ... $last (one transaction each, stop on first failure)."
  for p in "${PLAN[@]}"; do
    set -- $p; file=$1 sha=$2 mig=$3 req=${4:-}
    [[ "$file" =~ ^00(78|79)_ ]] && commit=$PR_COMMIT || commit=$BASE_COMMIT
    step apply "$file" "$sha" "$commit" "$mig" "$req" ""
  done
  log "apply finished: everything through $THROUGH is applied"
fi

# ----------------------------------------------------------------- rollback (0079 first, then 0078)
if [ "$MODE" = rollback ]; then
  if [ "$RB_TARGET" = 0079 ]; then
    mig=0079_active_role_and_academic_permissions; forbid=""
  else
    mig=0078_assessment_engine; forbid=0079_active_role_and_academic_permissions
    [ "${NET[$forbid]:-}" = apply ] && die "roll back 0079 first"
  fi
  [ "${NET[$mig]:-}" = apply ] || die "$mig is not applied"
  for e in "${ROLLBACKS[@]}"; do set -- $e; [ "$1" = "$mig.down.sql" ] && sha=$2; done
  confirm "Roll back $mig on STAGING $PGHOST. This deletes that migration's tables and data (see the header of $mig.down.sql)."
  step rollback "$mig.down.sql" "$sha" "$PR_COMMIT" "$mig" "" "$forbid"
  log "rollback finished: $mig"
fi

# The password must never reach the log.
if grep -qF -- "$PGPASSWORD" "$LOG"; then : > "$LOG"; die "log contained the password and was emptied"; fi
log "log: $LOG"
