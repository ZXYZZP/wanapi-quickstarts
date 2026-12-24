# FLUX 3.1 stills to Seedance video

`flux-3.1-image` is live on WanAPI for FLUX 3.1 image generation alongside
`flux-kontext-pro`, `flux-2-pro` and `flux-klein-2`. FLUX creates the still.
To animate it on the same balance, upload the local PNG via free
`POST /v1/media` and submit a `seedance-2.6-flash` video job. Other video
models include `kling-v4`, `muse-video-2` and `magi-2`. Check each model's
reference input requirements before switching.

**Each run submits one billable task.** Image and video generation are
separate choices. If you already have a PNG, skip straight to animation.

From this directory, supply a key for the selected site through a secret
manager or a hidden Bash prompt. The default base is `https://api.wanapi.ai/v1`.
Set `WANAPI_SITE=cn` for mainland China. An explicit `WANAPI_BASE_URL` takes precedence.

```bash
read -rs -p 'WanAPI key: ' WANAPI_KEY
export WANAPI_KEY
# For mainland China, use a mainland key and set
# export WANAPI_BASE_URL=https://api.wanapis.com/v1
```

## Generate a still

```bash
python3 generate.py
# Alternative
# bash generate.sh
```

The default submits `POST /v1/images/tasks` with `resolution="1K"`,
`quality="quality"`, `aspect_ratio="1:1"` and `output_format="png"`. It polls
`GET /v1/images/tasks/{task_id}` and prints the image URL. Download the PNG
as `still.png` if you want to animate it. Keep your key off third-party URLs.

## Animate a local PNG

```bash
python3 generate.py --animate still.png
# Alternative (bash generate.sh still.png also works)
# bash generate.sh --animate still.png
```

The free multipart upload sends `model=seedance-2.6-flash`, `media_type=image`
and the file. The script passes the temporary signed URL in `reference_images`
to `POST /v1/video/generations` for a five-second, 720p video with sound and
an adaptive aspect ratio. It polls `GET /v1/video/generations/{task_id}`
and prints the MP4 download URL. Keep signed links private. A WanAPI
`/v1/videos/.../content` link requires the same Bearer key on the API host.

[Python](generate.py) uses only the standard library. [Bash](generate.sh)
uses cURL and the adjacent Python parsers. Both poll every five seconds.
Check the existing task before resubmitting after a timeout.

[FLUX 3.1 API pricing](https://wanapi.ai/compare/flux-3-1-api-pricing) ·
[Multimodal API pricing](https://wanapi.ai/compare/multimodal-api-pricing)
