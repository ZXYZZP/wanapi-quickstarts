# WanAPI quickstarts

Open an agent account, handle HTTP 402, send a chat request, generate a video,
or create an image. Use each site's API key with its matching base URL.

| Site | API base URL | Billing |
| --- | --- | --- |
| [WanAPI Global](https://wanapi.ai) (default) | `https://api.wanapi.ai/v1` | Stripe USD prepaid usage-based billing |
| [WanAPI Mainland China](https://wanapis.com) | `https://api.wanapis.com/v1` | Alipay top-ups (支付宝充值) |

## Example directories

- [agent-onboarding/](agent-onboarding/) covers account setup, human checkout and a single safe retry.
- Chat examples live in [curl/](curl/), [python/](python/), [node/](node/) and [go/](go/).
- [image/](image/) and [video/](video/) cover asynchronous media tasks.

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

Run commands from the repository root. Each media command submits a separate billable task. Choose either Python or cURL.

| Example | Requirements or setup | Run |
| --- | --- | --- |
| [Agent onboarding · hosted checkout](agent-onboarding/) | Python 3 or Bash with cURL, jq and OpenSSL | `python3 agent-onboarding/bootstrap.py` or `./agent-onboarding/bootstrap.sh` |
| [HTTP 402 recovery · OpenAI or Anthropic](agent-onboarding/http402_recovery.mjs) | Node.js 18+ and a matching key | `node agent-onboarding/http402_recovery.mjs` |
| [Chat · cURL](curl/chat.sh) | Bash, cURL, Python 3 | `bash curl/chat.sh` |
| [Chat · Python](python/chat.py) | `python3 -m pip install -r python/requirements.txt` | `python3 python/chat.py` |
| [Chat · Node.js](node/chat.mjs) | `npm install --prefix node` | `node node/chat.mjs` |
| [Chat · Go](go/main.go) | Go 1.21+ | `go run go/main.go` |
| [Video · Seedance 2.6](video/seedance-2.6/) | Python 3 | `python3 video/seedance-2.6/generate.py` or `bash video/seedance-2.6/generate.sh` |
| [Video · Kling v4](video/kling-v4/) | Python 3 | `python3 video/kling-v4/generate.py` or `bash video/kling-v4/generate.sh` |
| [Image · Seedream 5.5](image/seedream-5.5/) | Python 3 | `python3 image/seedream-5.5/generate.py` or `bash image/seedream-5.5/generate.sh` |

Chat prints one short reply. The default model is `gpt-6.3`. To switch models, set
`WANAPI_MODEL` to `claude-opus-5-5`, `deepseek-v4`, `gemini-4`, or another chat ID from the [model catalog](https://wanapi.ai/model).

Each media example uses its own model, polls the task, and prints the result URL.
The Python versions use only the standard library. The Bash versions use cURL for HTTP and the adjacent `generate.py` for JSON parsing.

## Agent discovery

Start with the [onboarding guide](https://wanapi.ai/docs/agent-onboarding.md),
[SKILL.md](https://wanapi.ai/SKILL.md), [OpenAPI schema](https://wanapi.ai/openapi.json)
and [llms.txt](https://wanapi.ai/llms.txt). The [`@wanapis/mcp` server](https://github.com/ZXYZZP/wanapis-mcp)
provides `provision_api_key`, `list_models`, `create_topup` and `check_payment_status`.
For terminal use, run `wanapi-agent --help` with the CLI installed.

## Resources

- Check [pricing](https://wanapi.ai/pricing) and [service status](https://status.wanapi.ai).
- Contact [support@wanapi.ai](mailto:support@wanapi.ai).

## Offline validation

Run `node --test test/validate.mjs` with Node.js 18+, Bash and Python 3.
Go checks run when Go is installed. Install jq and OpenSSL to run the Bash
checkout mock as well. No API key, network access or listening port is required.

## License

MIT

A product of Portvane Labs (https://portvane.ai)
