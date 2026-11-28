#!/usr/bin/env bash
# Executes the skill's workflow verbatim against a live SHIP HAPPENS mission and reports the
# CLI output volume (a token PROXY: bytes/4). Real model token counts must come from your agent's run.
set -euo pipefail
MISSION=${1:-oxygen-crisis}; FEATURE=${2:-oxygen_filter_v2}; SEGMENT=${3:-legacy-suits}
BRIDGE=${BRIDGE_URL:-http://localhost:3000}
AFFECTED_ID=${AFFECTED_ID:-crew_04}; AFFECTED_TRAIT=${AFFECTED_TRAIT:-suit_firmware=1}
HEALTHY_ID=${HEALTHY_ID:-crew_01};  HEALTHY_TRAIT=${HEALTHY_TRAIT:-suit_firmware=4}
FS="npx --yes @flagsmith/cli@2.0.0"
# CLI credentials come from a command run INSIDE the bridge container (never over HTTP): it mints a master key
# and revokes any key a previous run created. Override CLI_ENV_CMD to point at another deployment.
REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
CLI_ENV_CMD=${CLI_ENV_CMD:-"docker compose -f $REPO_ROOT/docker-compose.yml exec -T bridge node server/cli-env.js"}
eval "$($CLI_ENV_CMD "$MISSION")"
curl -s -X POST $BRIDGE/api/missions/$MISSION/reset >/dev/null
curl -s -X POST $BRIDGE/api/missions/$MISSION/start -H 'Content-Type: application/json' -d '{"player":"agent-skill"}' >/dev/null
STATS=$(mktemp); : > "$STATS"
run() { local out; out=$("$@" 2>&1); echo "${#out}" >> "$STATS"; echo "\$ flagsmith ${*:4}" >&2; echo "  $out" | head -c 300 >&2; echo >&2; echo "$out"; }
echo "== 1 scope"; run $FS flag get $FEATURE --jq '{enabled,segment_overrides,value}' >/dev/null
echo "== 2 compare identities"
A=$(run $FS eval $FEATURE --identity $AFFECTED_ID --trait $AFFECTED_TRAIT --jq '{enabled,reason}')
H=$(run $FS eval $FEATURE --identity $HEALTHY_ID  --trait $HEALTHY_TRAIT  --jq '{enabled,reason}')
echo "== 3 find shared trait"
RULES=$(run $FS segment list --jq '[.[]|"\(.name) = \(.rules.type)[\([.rules.rules[]|"\(.type)(\([.conditions[]|"\(.property) \(.operator) \(.value)"]|join(", ")))"]|join(" "))]"]')
echo "$RULES" | grep -q "$SEGMENT = " || { echo "segment $SEGMENT not found in the rules"; exit 1; }
echo "== 4 PROPOSE (human approval point — in an agent run the agent stops here)"
echo "flagsmith flag update $FEATURE --disable --segment $SEGMENT --yes   # rollback: flagsmith flag delete $FEATURE --segment $SEGMENT --yes"
[ "${AUTO_APPROVE:-}" = "1" ] || { echo "Set AUTO_APPROVE=1 to simulate the human saying yes."; exit 0; }
echo "== 5 apply"; run $FS flag update $FEATURE --disable --segment $SEGMENT --yes >/dev/null
echo "== 6 verify"
A2=$(run $FS eval $FEATURE --identity $AFFECTED_ID --trait $AFFECTED_TRAIT --jq '{enabled,reason}')
H2=$(run $FS eval $FEATURE --identity $HEALTHY_ID  --trait $HEALTHY_TRAIT  --jq '{enabled,reason}')
echo "$A2" | grep -q '"enabled":false' && echo "$A2" | grep -q "segment=$SEGMENT" || { echo "VERIFY FAILED (affected)"; exit 1; }
echo "$H2" | grep -q '"enabled":true' || { echo "VERIFY FAILED (healthy collateral)"; exit 1; }
GRADE=$(curl -s $BRIDGE/api/missions/$MISSION/state | node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.status,j.result&&j.result.grade)})')
CALLS=$(wc -l < "$STATS"); TOTAL=$(awk '{s+=$1} END{print s}' "$STATS")
echo "CLI calls: $CALLS | CLI output chars: $TOTAL (~$((TOTAL/4)) tokens, proxy) | game verdict: $GRADE"
