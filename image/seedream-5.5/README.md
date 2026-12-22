# Seedream 5.5 image generation

Generate one 1K PNG with model ID `seedream-5-5`. Edit `prompt` in the script you run.

From this directory, set your [WanAPI](https://wanapi.ai) key and choose one command.
Each run submits a new task.

```bash
export WANAPI_KEY='your-api-key'
python3 generate.py
# Or use cURL with Python 3 for JSON parsing
# bash generate.sh
```

[Python](generate.py) uses only the standard library. [Bash](generate.sh) uses the
parsers in `generate.py`. Both default to `https://api.wanapi.ai/v1` and accept
`WANAPI_BASE_URL`.

The script submits `POST /images/tasks`, then polls `GET /images/tasks/{task_id}`
every five seconds. On success it prints the image URL, including when the gateway
returns it in `data.data.data.result.images[0].url[0]`. Download the image from
that direct link without sending your API key.

[Seedream guide](https://wanapi.ai/docs/seedream) ·
[Seedream 5.5 model](https://wanapi.ai/model/seedream-5-5) ·
[WanAPI pricing](https://wanapi.ai/pricing)
