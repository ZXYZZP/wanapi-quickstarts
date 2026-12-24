#!/usr/bin/env bash
set +x
set -euo pipefail

base=https://api.wanapi.ai/v1
if [[ ${WANAPI_SITE:-global} == cn ]]; then base=https://api.wanapis.com/v1; fi
base=${WANAPI_BASE_URL:-$base}
base=${base%/}
key=${WANAPI_KEY:?set WANAPI_KEY first}
[[ $key =~ ^[A-Za-z0-9._~+/-]+=*$ ]] || { echo "Invalid WANAPI_KEY" >&2; exit 1; }

api() {
  printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -q -fsS -K - --max-time 60 "$@"
}

if [[ $# == 0 ]]; then
  kind=image
  endpoint="$base/images/tasks"
  cd "$(dirname "$0")"
  body=$(python3 -B -c 'import json; from generate import IMAGE; print(json.dumps(IMAGE))')
else
  if [[ $# == 2 && $1 == --animate ]]; then shift; fi
  if [[ $# != 1 || $1 == -* || ! -f $1 || ! -s $1 ]]; then
    echo "Usage: bash generate.sh [--animate local.png]" >&2
    exit 1
  fi
  kind=video
  endpoint="$base/video/generations"
  # Quote the path for curl's form syntax, including commas and semicolons.
  file=${1//\\/\\\\}
  file=${file//\"/\\\"}
  uploaded=$(api "$base/media" -F "model=seedance-2.6-flash" -F "media_type=image" \
    -F "file=@\"$file\";type=image/png")
  cd "$(dirname "$0")"
  body=$(printf '%s' "$uploaded" |
    python3 -B -c 'import json, sys; from generate import video_body; print(json.dumps(video_body(json.load(sys.stdin))))')
fi

# The API key uses stdin. Pass the JSON (including any signed URL) on fd 3.
id=$(printf '%s' "$body" |
  api "$endpoint" -H "Content-Type: application/json" -d @/dev/fd/3 3<&0 |
  python3 -B -c 'import json, sys; from generate import task_id; print(task_id(json.load(sys.stdin)))')

echo "Polling $endpoint/$id" >&2
for ((i = 0; i < 180; i++)); do
  sleep 5
  url=$(api "$endpoint/$id" |
    python3 -B -c 'import json, sys; from generate import result_url; print(result_url(json.load(sys.stdin), sys.argv[1]))' "$kind")
  if [[ -n "$url" ]]; then
    echo "$url"
    exit 0
  fi
done
echo "Polling timed out" >&2
exit 1
