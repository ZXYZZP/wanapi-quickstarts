# WanAPI MCP quickstart

**Zero-login Agent Onboarding + HTTP 402 + Multi-modal (Text/Image/Video) in one MCP**
with the published npm package `@wanapis/mcp@0.3.0`. Start without a key to
open a profile, discover text models and handle checkout. Use the same server
for image and video tools. For a text request, see the [chat examples](../README.md#run-an-example).

## Connect a client

Choose one setup. All three set the Global media endpoint explicitly.
You can leave the key unset for onboarding. For authenticated media calls,
have the host inject `WANAPIS_API_KEY` from a secret manager before launch.
Never paste a key into a command, config file or chat.

### Claude Code

```bash
claude mcp add wanapis --env WANAPIS_BASE_URL=https://api.wanapi.ai/v1 -- npx -y --package=@wanapis/mcp@0.3.0 wanapis-mcp
```

### Codex

Merge [codex.config.toml](codex.config.toml) into `~/.codex/config.toml`.
The `env_vars` entry forwards the key when set.

```toml
[mcp_servers.wanapis]
command = "npx"
args = ["-y", "--package=@wanapis/mcp@0.3.0", "wanapis-mcp"]
env_vars = ["WANAPIS_API_KEY"]
env = { WANAPIS_BASE_URL = "https://api.wanapi.ai/v1" }
```

### Cursor / Windsurf

Merge [cursor.mcp.json](cursor.mcp.json) into your client's MCP configuration.

```json
{
  "mcpServers": {
    "wanapis": {
      "command": "npx",
      "args": ["-y", "--package=@wanapis/mcp@0.3.0", "wanapis-mcp"],
      "env": { "WANAPIS_BASE_URL": "https://api.wanapi.ai/v1" }
    }
  }
}
```

## Onboarding and HTTP 402

Keep the server running for an in-memory profile. Where the Agent API is enabled,
use these tools in order, with no preconfigured key.

1. Call `provision_api_key` with `{"site":"global","profile":"demo"}` to open
   and verify an account. Use `list_models` with `{"profile":"demo"}` to see
   the models accessible to that profile.
2. When a top-up is requested, use `create_topup` with the profile, agreed
   amount and currency. Global usage is prepaid in USD via Stripe.
   Only a human can confirm payment at the hosted checkout. No automatic charges.
3. Use `check_payment_status` with the same profile and `order_id`. For an
   HTTP 402 with `error.code="insufficient_user_quota"` and `error.payment`,
   validate the checkout link and check that order first. Retry the original
   request once only after `status="paid"` and `can_resume=true`.
   See the [HTTP 402 example](../agent-onboarding/).

Read the bundled guide offline once the package is installed or cached.
The first `npx` invocation may need npm access. For a fully offline session,
run `export npm_config_offline=true` before the command.

```bash
npx -y --package=@wanapis/mcp@0.3.0 wanapi-agent guide --site global
```

The server also exposes `wanapi://docs/onboarding-guide` and
`wanapi://docs/http-402-protocol` as offline resources.

## Estimate and generate

Profile creation does not export a media key. `wanapis_list_models` and
`wanapis_estimate_cost` use public catalog data. Authenticated tools use the
site key from the environment.

| Tool | Use |
| --- | --- |
| `wanapis_list_models` | Check live model IDs and supported settings. |
| `wanapis_estimate_cost` | Estimate the selected settings before submitting. |
| `wanapis_upload_media` | Upload a local reference for free, including a temporary URL for Seedance. |
| `wanapis_generate_image` | Generate an image or start an image task. |
| `wanapis_generate_video` | Submit a video and get its `task_id`. |
| `wanapis_check_task` | Inspect status, output and billing. |
| `wanapis_regenerate_video` | Request a new render from an eligible H3 video. |
| `wanapis_optimize_prompt` | Submit a separately billed H3 text optimization task. |

Run the [Node.js 22+ client](estimate_and_generate.mjs) from this directory.

```bash
npm install
node estimate_and_generate.mjs --dry-run
# With a key, review the estimate and decide whether to submit
node estimate_and_generate.mjs
```

Both commands start the pinned server and request a **live** estimate for
five seconds of `seedance-2.6-flash` at 720p. The estimate can be in CNY.
Compare its currency with the [live USD price table](https://wanapi.ai/compare/multimodal-api-pricing).
Only typing exactly `yes` at the terminal submits one billable video. Dry runs,
missing credentials and piped input stop after the quote. Check the returned
`task_id` with `wanapis_check_task` and `kind="video"` for the actual charge.

The client accepts `WANAPIS_API_KEY`, `WANAPI_API_KEY` or the repository's
`WANAPI_KEY` in that order and passes the key as `WANAPI_API_KEY` to the server.
For mainland China, use a mainland key and a separate `site="cn"` profile.
Set `WANAPIS_BASE_URL=https://api.wanapis.com/v1` in the templates or remove
both base URL variables to use the bare server's mainland default. The Node
example defaults to Global, so use `WANAPI_SITE=cn` there or set the mainland
URL explicitly. `WANAPIS_BASE_URL` takes precedence over `WANAPI_BASE_URL`
and then the site default. Mainland usage is prepaid via Alipay (支付宝充值).

[Agent onboarding](https://wanapi.ai/docs/agent-onboarding) ·
[Agent HTTP 402 payments](https://wanapi.ai/guides/agent-http-402-payments) ·
[Multimodal API pricing](https://wanapi.ai/compare/multimodal-api-pricing)
