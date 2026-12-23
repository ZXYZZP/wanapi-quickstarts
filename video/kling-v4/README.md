# Kling v4 video generation

Generate a five-second 720p widescreen video with `kling-v4`. The example uses
a 16:9 aspect ratio. Edit `prompt` in the script you run.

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

The script submits `POST /video/generations`, then polls
`GET /video/generations/{task_id}` every five seconds. It prints the video URL
on success. For a WanAPI `/v1/videos/.../content` link, use the same Bearer key
to download from the API host. Never send the key to a third-party URL.

[Kling API pricing comparison](https://wanapi.ai/compare/kling-api-pricing) ·
[Kling v4 model](https://wanapi.ai/model/kling-v4) ·
[WanAPI pricing](https://wanapi.ai/pricing)
