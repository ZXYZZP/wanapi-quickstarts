#!/usr/bin/env bash
set +x
set -euo pipefail
cd "$(dirname "$0")"  # Use the JSON parsers in the adjacent generate.py.

base=${WANAPI_BASE_URL:-https://api.wanapi.ai/v1}
endpoint="${base%/}/video/generations"
auth="Authorization: Bearer ${WANAPI_KEY:?set WANAPI_KEY first}"

id=$(printf '%s\n' "$auth" | curl -fsS -H @- --max-time 60 "$endpoint" -H "Content-Type: application/json" \
  -d '{
    "model": "seedance-2.6",
    "prompt": "Waves wash over black sand at sunrise, with the sound of surf.",
    "duration": 5,
    "resolution": "720p",
    "aspect_ratio": "adaptive",
    "generate_audio": true
  }' |
  python3 -B -c 'import json, sys; from generate import task_id; print(task_id(json.load(sys.stdin)))')

echo "Polling $endpoint/$id" >&2
for ((i = 0; i < 180; i++)); do
  sleep 5
  url=$(printf '%s\n' "$auth" | curl -fsS -H @- --max-time 60 "$endpoint/$id" |
    python3 -B -c 'import json, sys; from generate import result_url; print(result_url(json.load(sys.stdin)))')
  if [[ -n "$url" ]]; then
    echo "$url"
    exit 0
  fi
done
echo "Polling timed out" >&2
exit 1
