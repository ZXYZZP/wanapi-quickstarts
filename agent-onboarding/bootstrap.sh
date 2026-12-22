#!/usr/bin/env bash
set +x
set -euo pipefail
set +a  # Keep temporary values out of child environments.
# Don't load per-user curl options such as tracing, output files or redirects.
export CURL_HOME=/dev/null XDG_CONFIG_HOME=/dev/null HOME=/dev/null

fail() { printf '%s\n' "$1" >&2; exit 1; }

site=${WANAPI_SITE:-global}
case "$site" in
  global)
    base=https://api.wanapi.ai/v1
    currency=USD
    amount=${WANAPI_TOPUP_AMOUNT:-510}
    [[ $amount =~ ^(510|1050|1950)$ ]] || fail "Invalid USD tier."
    checkout_prefix=https://checkout.stripe.com/
    ;;
  cn)
    base=https://api.wanapis.com/v1
    currency=CNY
    amount=${WANAPI_TOPUP_AMOUNT:-1000}
    [[ $amount =~ ^(1000|3000|5000)$ ]] || fail "Invalid CNY tier."
    checkout_prefix=https://pay.wanapis.com/
    ;;
  *) fail "Choose WANAPI_SITE=global or cn." ;;
esac
base=${WANAPI_BASE_URL:-$base}
base=${base%/}
[[ $base =~ ^(https://[a-zA-Z0-9.-]+|https?://(localhost|127\.0\.0\.1|\[::1\]))(:[0-9]+)?(/v1)?$ ]] ||
  fail "Use an HTTPS API base or a loopback mock."
base="${base%/v1}/v1"
limit=${WANAPI_MAX_POLL_SECONDS:-300}
[[ $limit =~ ^[1-9][0-9]{0,8}$ ]] || fail "Invalid polling timeout."

# In production, store credentials in a local keychain or encrypted store.
# Keep private headers on stdin. Never use here-strings or files for secrets.
install_id=$(openssl rand -hex 16)
signup=$(openssl rand -hex 32)
account=$(printf 'Idempotency-Key: %s\nX-Agent-Install-Id: %s\nX-WanAPI-Site: %s\n' "$signup" "$install_id" "$site" |
  curl -fsS -H @- --max-time 30 -H 'Content-Type: application/json' -d '{}' "$base/agent/onboard")
credentials=$(printf '%s' "$account" | jq -ser --arg site "$site" '
  select(length == 1) | .[0] | select((.site // $site) == $site) | [.api_key, .setup_token]
  | select(all(.[]; type == "string" and test("^[A-Za-z0-9_.~-]+\\z"))) | .[]
' 2>/dev/null) || fail "Invalid onboarding response."
key=${credentials%%$'\n'*}
setup=${credentials#*$'\n'}
unset account credentials signup

printf 'Authorization: Bearer %s\n' "$key" |
  curl -fsS -H @- --max-time 30 "$base/models" |
  jq -se 'length == 1 and (.[0].data | type == "array")' >/dev/null 2>&1 || fail "Model discovery failed."

purchase=$(openssl rand -hex 32)
tier=$(printf '{"amount":%s,"currency":"%s"}' "$amount" "$currency")
order=$(printf 'Authorization: Bearer %s\nX-WanAPI-Setup: %s\nIdempotency-Key: %s\nX-Agent-Install-Id: %s\nX-WanAPI-Site: %s\n' \
  "$key" "$setup" "$purchase" "$install_id" "$site" |
  curl -fsS -H @- --max-time 30 -H 'Content-Type: application/json' -d "$tier" "$base/agent/topup")

# Validate every payment field before displaying anything from the response.
public=$(printf '%s' "$order" | jq -ser --arg prefix "$checkout_prefix" --arg site "$site" --argjson tier "$tier" '
  def safe_link($start):
    type == "string" and startswith($start) and (test("[^!-~]|\\\\|/(\\.|%2e){1,2}(/|[?#]|$)"; "i") | not);
  select(length == 1) | .[0]
  | select((.site // $site) == $site and (.status // "pending") == "pending"
    and (.amount // $tier.amount) == $tier.amount and (.currency // $tier.currency) == $tier.currency)
  | select(.order_id | test("^[A-Za-z0-9_-]{1,128}\\z"))
  | select(.checkout_url | safe_link($prefix))
  | select(if $site == "cn" then
      (.qr_image_url | safe_link($prefix + "qr/")) and
      (.qr_ascii | type == "string" and utf8bytelength <= 16384 and test("\\S")
        and (test("[\u0000-\u0009\u000b-\u001f\u007f-\u009f]") | not))
    else (has("qr_image_url") or has("qr_ascii")) | not end)
  | .order_id, .checkout_url
' 2>/dev/null) || fail "Unsafe checkout response."
[[ $public != *"$key"* && $public != *"$setup"* ]] || fail "Unsafe checkout response."
unset setup order purchase
id=${public%%$'\n'*}
checkout=${public#*$'\n'}
printf 'order_id=%s\ncheckout_url=%s\n' "$id" "$checkout"
printf 'Please review and confirm payment yourself at the hosted checkout.\n'

delay=3
deadline=$((SECONDS + limit))
while (( SECONDS + delay < deadline )); do
  sleep "$delay"
  remaining=$((deadline - SECONDS))
  (( remaining > 0 )) || break
  status=$(printf 'Authorization: Bearer %s\nX-WanAPI-Site: %s\n' "$key" "$site" |
    curl -fsS -H @- --max-time "$((remaining < 30 ? remaining : 30))" "$base/agent/orders/$id" |
    jq -ser --arg id "$id" '
      select(length == 1) | .[0] | select((.order_id // $id) == $id)
      | if .status == "paid" and .can_resume == true then "paid"
        elif .status == "pending" then "pending"
        elif .status == "expired" or .status == "failed" then .status
        else "cannot resume" end
    ' 2>/dev/null) || fail "Order lookup failed."
  printf 'status=%s\n' "$status"
  case "$status" in
    paid) exit 0 ;;
    pending) delay=$((delay < 8 ? delay * 2 : 15)) ;;
    *) exit 1 ;;
  esac
done
fail "Polling time limit reached. Check the existing order before paying again."
