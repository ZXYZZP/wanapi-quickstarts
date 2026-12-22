# WanAPI quickstarts

Send an OpenAI-compatible chat request, generate a video, or create an image.
Choose a site and use its API key with the matching base URL.

| Site | API base URL | Billing |
| --- | --- | --- |
| [WanAPI Global](https://wanapi.ai) (default) | `https://api.wanapi.ai/v1` | Stripe USD prepaid usage-based billing |
| [WanAPI Mainland China](https://wanapis.com) | `https://api.wanapis.com/v1` | Alipay top-ups (支付宝充值) |

## Run an example

Set your key in the current shell. All examples use Bearer authentication.

```bash
export WANAPI_KEY='your-api-key'
# For Mainland China, also set the matching endpoint
# export WANAPI_BASE_URL='https://api.wanapis.com/v1'
```

Run commands from the repository root. Each media command submits a separate billable task. Choose either Python or cURL.

| Example | Requirements or setup | Run |
| --- | --- | --- |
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

## Resources

- Check [pricing](https://wanapi.ai/pricing) and [service status](https://status.wanapi.ai).
- For agents, see [llms.txt](https://wanapi.ai/llms.txt) and the [`@wanapis/mcp` server](https://github.com/ZXYZZP/wanapis-mcp).
- Contact [support@wanapi.ai](mailto:support@wanapi.ai).

## Offline validation

Run `node --test test/validate.mjs` with Node.js, Bash and Python 3.
Go checks run when the Go toolchain is installed. No API key is required.

## License

MIT

A product of Portvane Labs (https://portvane.ai)
