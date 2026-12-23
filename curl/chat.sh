#!/usr/bin/env bash
set +x
set -euo pipefail

base=${WANAPI_BASE_URL:-https://api.wanapi.ai/v1}
auth="Authorization: Bearer ${WANAPI_KEY:?set WANAPI_KEY first}"
# Also try claude-opus-5-5, deepseek-v4 or gemini-4.
model=${WANAPI_MODEL:-gpt-6.3}
body=$(python3 -c '
import json, sys
print(json.dumps({
    "model": sys.argv[1],
    "messages": [{"role": "user", "content": "Say hello in one short sentence."}]
}))' "$model")

printf '%s\n' "$auth" |
  curl -fsS -H @- "${base%/}/chat/completions" \
    -H "Content-Type: application/json" -d "$body" |
  python3 -c 'import json, sys; print(json.load(sys.stdin)["choices"][0]["message"]["content"])'
