# Agent onboarding and HTTP 402 recovery

An agent can open an anonymous account, verify access, display a hosted
checkout and check whether funds have arrived. **Only a human can approve
payment.** Review the merchant, amount and currency at checkout. Never collect
or fill in card details, automate confirmation or treat a browser redirect as
proof of payment.

| `WANAPI_SITE` | API base | Hosted checkout | `WANAPI_TOPUP_AMOUNT` |
| --- | --- | --- | --- |
| `global` (default) | `https://api.wanapi.ai/v1` | Stripe · `https://checkout.stripe.com/` | USD cents · **510**, 1050, 1950 |
| `cn` | `https://api.wanapis.com/v1` | Alipay · `https://pay.wanapis.com/` | CNY fen (分) · **1000**, 3000, 5000 |

The first amount in each row is the default. A mainland QR image must also
use `https://pay.wanapis.com/qr/`. The examples reject terminal escape sequences
in QR text. Keep the checkout link and QR code private.

## Open an account

Run **one** command from the repository root. Each run opens a new account and
requests a real top-up order where the feature is enabled.

```bash
# Python 3 standard library, global, USD 5.10
python3 agent-onboarding/bootstrap.py

# Alternative with Bash, curl, jq and openssl, mainland, CNY 30
WANAPI_SITE=cn WANAPI_TOPUP_AMOUNT=3000 ./agent-onboarding/bootstrap.sh
```

1. [Python](bootstrap.py) and [Bash](bootstrap.sh) call `POST /v1/agent/onboard`
   with a random installation ID and idempotency key. They verify the new
   Bearer key with `GET /v1/models`.
2. They send the amount and currency to `POST /v1/agent/topup` with a fresh
   idempotency key and the anonymous account's `X-WanAPI-Setup` proof.
   After validation they print the order ID and checkout link. Python also
   prints the mainland terminal QR code.
3. Confirm payment yourself at the hosted checkout. The scripts query
   `GET /v1/agent/orders/{order_id}` using the same Bearer key. Polling starts
   after 3 seconds and backs off to 15 seconds. Python and Node also respect
   longer `Retry-After` delays. Set `WANAPI_MAX_POLL_SECONDS` to change the
   default 300-second budget. A timeout leaves payment uncertain. Keep the
   order ID and check the existing order before considering another payment.

**These demos discard credentials on exit.** They keep `api_key` and
`setup_token` in memory and never print them. A production client must save
them in a local keychain or encrypted store before starting checkout, so it can
resume after a restart. Never put them in command arguments, logs, chat or
plaintext files. Use the same operation's idempotency key if recovering a lost
creation response. Starting the script again creates a separate account.

## Recover one rejected model request

[The Node.js 18+ example](http402_recovery.mjs) runs independently of the
bootstrap scripts. Have a secret manager inject `WANAPI_KEY` for the selected
site. For an anonymous account, also inject its `WANAPI_SETUP_TOKEN`. Each
command below sends a potentially billable request using native `fetch`.

```bash
# OpenAI Chat Completions, gpt-6.3
WANAPI_FORMAT=openai node agent-onboarding/http402_recovery.mjs

# Anthropic Messages, claude-sonnet-5-6
WANAPI_SITE=cn WANAPI_FORMAT=anthropic node agent-onboarding/http402_recovery.mjs
```

Both formats support either site. The default is `openai`. The client sends
`X-WanAPI-Payment: v0` on `POST /v1/chat/completions` or `POST /v1/messages`
and adds `X-WanAPI-Setup` when the anonymous proof is present.

- **200** prints the model's reply.
- **402** permits recovery only for `error.code === "insufficient_user_quota"`
  with `error.payment`. The client validates `topup_url`, shows it for human
  confirmation and polls that order. Only `status === "paid"` together with
  `can_resume === true` allows **one** replay of the original request.
- A second **402**, a **403** (such as disabled 402 negotiation or an exhausted
  token limit), an invalid link or an ambiguous network failure stops the client.
  It never pays or retries in a loop.

## Offline checks and discovery

Run `node --test test/validate.mjs` from the repository root. The mocks need
no real credentials or sockets. To point a script at your own trusted local
mock, set `WANAPI_BASE_URL` to a value such as `http://127.0.0.1:8080/v1`.
Use test credentials only. This override does not change the checkout allowlist.

See the [onboarding guide](https://wanapi.ai/docs/agent-onboarding.md),
[SKILL.md](https://wanapi.ai/SKILL.md) and [OpenAPI schema](https://wanapi.ai/openapi.json).
The [`@wanapis/mcp` server](https://github.com/ZXYZZP/wanapis-mcp) offers four
atomic tools for this workflow, `provision_api_key`, `list_models`,
`create_topup` and `check_payment_status`. For the [`wanapi-agent` CLI](https://wanapi.ai/docs/agent-onboarding.md),
run `wanapi-agent --help` to see the commands available in your installation.
