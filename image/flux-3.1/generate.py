import argparse
import json
import os
import secrets
import sys
import time
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

DEFAULT_BASE = "https://api.wanapis.com/v1" if os.getenv("WANAPI_SITE") == "cn" else "https://api.wanapi.ai/v1"
BASE = (os.getenv("WANAPI_BASE_URL") or DEFAULT_BASE).rstrip("/")
IMAGE = {
    "model": "flux-3.1-image",
    "prompt": "A white sailboat in a calm bay at sunrise, warm light on the sails.",
    "resolution": "1K",
    "quality": "quality",
    "aspect_ratio": "1:1",
    "output_format": "png",
}
VIDEO_MODEL = "seedance-2.6-flash"


def request(url, body=None, content_type="application/json"):
    headers = {"Authorization": "Bearer " + os.environ["WANAPI_KEY"]}
    if body is not None:
        headers["Content-Type"] = content_type
        if isinstance(body, dict):
            body = json.dumps(body).encode()
    with urlopen(Request(url, data=body, headers=headers), timeout=60) as response:
        return json.load(response)


def upload(path):
    png = Path(path).read_bytes()
    if not png:
        sys.exit("Empty PNG file")
    boundary = secrets.token_hex(24)
    fields = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\n{VIDEO_MODEL}\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="media_type"\r\n\r\nimage\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="still.png"\r\n'
        'Content-Type: image/png\r\n\r\n'
    )
    body = fields.encode() + png + f"\r\n--{boundary}--\r\n".encode()
    return request(BASE + "/media", body, f"multipart/form-data; boundary={boundary}")


def video_body(uploaded):
    url = uploaded.get("url") or (uploaded.get("data") or {}).get("url")
    parsed = urlsplit(url) if isinstance(url, str) else None
    if not parsed or parsed.scheme not in ("http", "https") or not parsed.hostname:
        sys.exit("Upload returned no temporary URL")
    return {
        "model": VIDEO_MODEL,
        "prompt": "The boat glides forward as the sails fill with wind. Gentle sounds of waves.",
        "duration": 5,
        "resolution": "720p",
        "aspect_ratio": "adaptive",
        "generate_audio": True,
        "reference_images": [url],
    }


def task_id(reply):
    data = reply.get("data") or {}
    if isinstance(data, list):
        data = data[0]
    nested = data if isinstance(data, str) else data.get("task_id")
    value = reply.get("task_id") or reply.get("id") or nested
    if not value:
        sys.exit("Submission returned no task ID")
    return quote(str(value), safe="")


def result_url(reply, kind="image"):
    data = reply.get("data")
    task = data if isinstance(data, dict) and "status" in data else reply
    status = str(task.get("status", "")).lower()
    if status in ("failure", "failed", "error", "canceled", "cancelled", "expired"):
        sys.exit(task.get("fail_reason") or f"Task {status}")
    if status and status not in ("success", "succeeded", "completed"):
        return ""

    # The gateway may wrap the provider response in additional data objects.
    while isinstance(reply, dict):
        url = reply.get("result_url") or reply.get(kind + "_url")
        url = url or (reply.get("content") or {}).get(kind + "_url")
        items = (reply.get("result") or {}).get(kind + "s")
        if not url and items:
            url = items[0].get("url")
        if url:
            return url[0] if isinstance(url, list) else url
        reply = reply.get("data")
    sys.exit(f"No {kind} URL in task response")


def main():
    parser = argparse.ArgumentParser(description="Generate one FLUX still or animate an existing PNG.")
    parser.add_argument("--animate", metavar="PNG", help="upload this local PNG and submit one video")
    args = parser.parse_args()
    if args.animate is None:
        endpoint, kind, body = BASE + "/images/tasks", "image", IMAGE
    else:
        endpoint, kind = BASE + "/video/generations", "video"
        body = video_body(upload(args.animate))

    poll_url = endpoint + "/" + task_id(request(endpoint, body))
    print(f"Polling {poll_url}", file=sys.stderr)
    for _ in range(180):
        time.sleep(5)
        url = result_url(request(poll_url), kind)
        if url:
            print(url)
            return
    sys.exit("Polling timed out")


if __name__ == "__main__":
    main()
