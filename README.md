# WanAPI quickstarts

**Zero-login Agent Onboarding + HTTP 402 + Multi-modal (Text/Image/Video) in one MCP**

[Connect `@wanapis/mcp@0.3.0`](mcp/) to Claude Code, Codex, Cursor or Windsurf.
Start without a key for onboarding, discover text models and estimate a video
before spending. For authenticated calls, pair each site's key with its base URL.

| Site | API base URL | Billing |
| --- | --- | --- |
| [WanAPI Global](https://wanapi.ai) (default) | `https://api.wanapi.ai/v1` | Stripe USD prepaid usage-based billing |
| [WanAPI Mainland China](https://wanapis.com) | `https://api.wanapis.com/v1` | Alipay top-ups (支付宝充值) |

Only a human confirms payment at the hosted checkout. There are no automatic top-ups.

## Example directories

- [mcp/](mcp/) includes client configs, the offline guide command and an interactive video estimate.
- [agent-onboarding/](agent-onboarding/) covers account setup, human checkout and a single safe retry.
- Chat examples live in [curl/](curl/), [python/](python/), [node/](node/) and [go/](go/).
- [image/](image/) and [video/](video/) cover synchronous PNGs, asynchronous tasks and image-to-video.

## Run an example

The agent bootstrap creates a new anonymous account and a real checkout.
Only a human can confirm payment. Read the [storage and payment notes](agent-onboarding/README.md)
before running it. Use `WANAPI_SITE=cn` for the mainland agent examples.

For chat, media and HTTP 402 recovery, supply an existing key through a secret
manager or enter it at a hidden Bash prompt.

```bash
read -rs -p 'WanAPI key: ' WANAPI_KEY
export WANAPI_KEY
# For mainland chat and media, also set the matching endpoint
# export WANAPI_BASE_URL='https://api.wanapis.com/v1'
```

Run commands from the repository root. The MCP dry run requests a live quote
only. Each direct media command submits a separate billable task. Choose either Python or cURL.

| Example | Requirements or setup | Run |
| --- | --- | --- |
| [MCP · estimate before generating](mcp/) | Node.js 22+, `npm install --prefix mcp` | `node mcp/estimate_and_generate.mjs --dry-run` |
| [Agent onboarding · hosted checkout](agent-onboarding/) | Python 3 or Bash with cURL, jq and OpenSSL | `python3 agent-onboarding/bootstrap.py` or `./agent-onboarding/bootstrap.sh` |
| [HTTP 402 recovery · OpenAI or Anthropic](agent-onboarding/http402_recovery.mjs) | Node.js 18+ and a matching key | `node agent-onboarding/http402_recovery.mjs` |
| [Chat · cURL](curl/chat.sh) | Bash, cURL, Python 3 | `bash curl/chat.sh` |
| [Chat · Python](python/chat.py) | `python3 -m pip install -r python/requirements.txt` | `python3 python/chat.py` |
| [Chat · Node.js](node/chat.mjs) | `npm install --prefix node` | `node node/chat.mjs` |
| [Chat · Go](go/main.go) | Go 1.21+ | `go run go/main.go` |
| [Video · Seedance 2.6](video/seedance-2.6/) | Python 3 | `python3 video/seedance-2.6/generate.py` or `bash video/seedance-2.6/generate.sh` |
| [Video · Kling v4](video/kling-v4/) | Python 3 | `python3 video/kling-v4/generate.py` or `bash video/kling-v4/generate.sh` |
| [Image · Seedream 5.5](image/seedream-5.5/) | Python 3 | `python3 image/seedream-5.5/generate.py` or `bash image/seedream-5.5/generate.sh` |
| [Image · GPT Image 2](image/gpt-image-2/) | Python 3 | `python3 image/gpt-image-2/generate_sync.py` or `python3 image/gpt-image-2/generate_async.py` |
| [Image to video · FLUX 3.1 and Seedance 2.6 Flash](image/flux-3.1/) | Python 3, local PNG for animation | `python3 image/flux-3.1/generate.py` or `python3 image/flux-3.1/generate.py --animate still.png` |

Chat prints one short reply. The default model is `gpt-6.3`. To switch models, set
`WANAPI_MODEL` to `claude-opus-5-5`, `deepseek-v4`, `gemini-4`, or another chat ID from the [model catalog](https://wanapi.ai/model).

Async examples poll and print the result URL. Synchronous GPT Image 2 saves
a PNG or prints a returned URL. The Python media scripts use only the standard
library. Bash uses cURL for HTTP and the adjacent Python scripts for JSON.

## Agent discovery

Start with the [onboarding guide](https://wanapi.ai/docs/agent-onboarding.md),
[SKILL.md](https://wanapi.ai/SKILL.md), [OpenAPI schema](https://wanapi.ai/openapi.json)
and [llms.txt](https://wanapi.ai/llms.txt). The [`@wanapis/mcp` server](https://github.com/ZXYZZP/wanapis-mcp)
provides `provision_api_key`, `list_models`, `create_topup`, `check_payment_status`
and [eight media tools](mcp/#estimate-and-generate). For terminal use, run
`wanapi-agent --help` with the CLI installed.

## Resources

- Compare [multimodal API pricing](https://wanapi.ai/compare/multimodal-api-pricing) and [video generation API pricing](https://wanapi.ai/compare/video-generation-api-pricing).
- Compare [GPT Image 2 pricing](https://wanapi.ai/compare/gpt-image-2-api-pricing) and [FLUX 3.1 pricing](https://wanapi.ai/compare/flux-3-1-api-pricing).
- Check [pricing](https://wanapi.ai/pricing) and [service status](https://status.wanapi.ai).
- Contact [support@wanapi.ai](mailto:support@wanapi.ai).

## Offline validation

Run `node --test test/validate.mjs` with Node.js 18+, Bash and Python 3.
Go checks run when Go is installed. Install jq and OpenSSL to run the Bash
checkout mock as well. No API key, network access or listening port is required.

## License

MIT

A product of Portvane Labs (https://portvane.ai)
