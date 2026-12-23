#!/usr/bin/env bash
set +x
set -euo pipefail

base=https://api.wanapi.ai/v1
if [[ ${WANAPI_SITE:-global} == cn ]]; then base=https://api.wanapis.com/v1; fi
base=${WANAPI_BASE_URL:-$base}
key=${WANAPI_KEY:?set WANAPI_KEY first}
[[ $key =~ ^[A-Za-z0-9._~+/-]+=*$ ]] || { echo "Invalid WANAPI_KEY" >&2; exit 1; }
output=${WANAPI_OUTPUT:-gpt-image-2.png}
[[ $output == /* ]] || output="$PWD/$output"
cd "$(dirname "$0")"  # Reuse the adjacent Python payloads and parsers.

api() {
  printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -q -fsS -K - "$@"
}

if [[ $# == 1 && $1 == --sync ]]; then
  body=$(python3 -B -c 'import json; from generate_sync import BODY; print(json.dumps(BODY))')
  api --max-time 600 "${base%/}/images/generations" -H "Content-Type: application/json" -d "$body" |
    python3 -B -c 'import json, sys; from generate_sync import save_image; save_image(json.load(sys.stdin), sys.argv[1])' "$output"
  exit 0
elif [[ $# != 0 ]]; then
  echo "Usage: bash generate.sh [--sync]" >&2
  exit 1
fi

endpoint="${base%/}/images/tasks"
body=$(python3 -B -c 'import json; from generate_async import BODY; print(json.dumps(BODY))')
id=$(api --max-time 60 "$endpoint" -H "Content-Type: application/json" -d "$body" |
  python3 -B -c 'import json, sys; from generate_async import task_id; print(task_id(json.load(sys.stdin)))')

echo "Polling $endpoint/$id" >&2
for ((i = 0; i < 180; i++)); do
  sleep 5
  url=$(api --max-time 60 "$endpoint/$id" |
    python3 -B -c 'import json, sys; from generate_async import result_url; print(result_url(json.load(sys.stdin)))')
  if [[ -n "$url" ]]; then
    echo "$url"
    exit 0
  fi
done
echo "Polling timed out" >&2
exit 1
