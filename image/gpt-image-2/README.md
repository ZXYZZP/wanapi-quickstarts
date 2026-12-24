# GPT Image 2 · sync or async

Choose the endpoint by **model ID**. Each command generates one image and
uses prepaid credit. Run just one example from this directory.

| Model | Required endpoint | Result |
| --- | --- | --- |
| `gpt-image-2` | Synchronous `POST /v1/images/generations` | PNG in `data[0].b64_json`, or a direct URL |
| `gpt-image-2-official` | Asynchronous `POST /v1/images/tasks` | Task ID to poll |
| `gpt-image-2.5-flare`, `gpt-image-2.5-sunburst` | Asynchronous `POST /v1/images/tasks` | Task ID to poll |
| `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst`, `gpt-image-2.6-ext` | Asynchronous `POST /v1/images/tasks` | Task ID to poll |

Supply `WANAPI_KEY` through a secret manager or this hidden Bash prompt.
Use the key for the selected site. Both Python 3 and Bash default to Global.
Set `WANAPI_SITE=cn` for mainland China. An explicit `WANAPI_BASE_URL` takes precedence.

```bash
read -rs -p 'WanAPI key: ' WANAPI_KEY
export WANAPI_KEY
# For mainland China, use a mainland key and set
# export WANAPI_BASE_URL=https://api.wanapis.com/v1
```

## Synchronous PNG

[generate_sync.py](generate_sync.py) requests one 1024×1024 image and writes
`gpt-image-2.png` in the current directory, replacing any existing file at that
path. Set `WANAPI_OUTPUT` for either version or pass `--output path.png` to
Python. If the response provides a URL instead, the script prints it.

```bash
python3 generate_sync.py
# Alternative
# WANAPI_OUTPUT=still.png bash generate.sh --sync
```

## Asynchronous image

[generate_async.py](generate_async.py) uses `gpt-image-2.6-flare`. Set
`quality` and `resolution` independently in `BODY`. The sample pairs
`quality="low"` with `resolution="1k"` and uses `size="1:1"` for the aspect
ratio. Both versions poll `GET /v1/images/tasks/{task_id}` every five seconds
and print the image URL. Failure or a polling timeout exits nonzero.

```bash
python3 generate_async.py
# Alternative
# bash generate.sh
```

[Bash](generate.sh) uses cURL with the adjacent Python scripts for JSON and
base64. Python uses only the standard library. The default API base is
`https://api.wanapi.ai/v1`. Check [GPT Image 2 API pricing](https://wanapi.ai/compare/gpt-image-2-api-pricing)
before choosing a model and settings.
