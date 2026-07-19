#!/usr/bin/env bash
# Minimal WanAPI chat example (OpenAI-compatible).
# Run:
#   export WANAPI_KEY=sk-...
#   bash chat.sh
set -euo pipefail

curl -sS https://api.wanapis.com/v1/chat/completions \
  -H "Authorization: Bearer ${WANAPI_KEY:?set WANAPI_KEY first}" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-5.5",
    "messages": [{"role": "user", "content": "Say hello in one short sentence."}]
  }' | python3 -c "import sys,json; print(json.load(sys.stdin)['choices'][0]['message']['content'])"
