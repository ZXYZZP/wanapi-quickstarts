import json
import os
import sys
import time
from urllib.parse import quote
from urllib.request import Request, urlopen

DEFAULT_BASE = "https://api.wanapis.com/v1" if os.getenv("WANAPI_SITE") == "cn" else "https://api.wanapi.ai/v1"
BASE = (os.getenv("WANAPI_BASE_URL") or DEFAULT_BASE).rstrip("/")
ENDPOINT = BASE + "/images/tasks"
BODY = {
    "model": "gpt-image-2.6-flare",
    "prompt": "A paper lighthouse on a folded blue sea, photographed from above.",
    "quality": "low",
    "resolution": "1k",
    "size": "1:1",
    "n": 1,
}


def request(url, body=None):
    headers = {"Authorization": "Bearer " + os.environ["WANAPI_KEY"]}
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    with urlopen(Request(url, data=data, headers=headers), timeout=60) as response:
        return json.load(response)


def task_id(reply):
    data = reply.get("data") or {}
    if isinstance(data, list):
        data = data[0]
    nested = data if isinstance(data, str) else data.get("task_id")
    value = reply.get("task_id") or reply.get("id") or nested
    if not value:
        sys.exit("Submission returned no task ID")
    return quote(str(value), safe="")


def result_url(reply):
    data = reply.get("data")
    task = data if isinstance(data, dict) and "status" in data else reply
    status = str(task.get("status", "")).lower()
    if status in ("failure", "failed", "error", "canceled", "cancelled", "expired"):
        sys.exit(task.get("fail_reason") or f"Task {status}")
    if status and status not in ("success", "succeeded", "completed"):
        return ""

    # The gateway may wrap the provider response in additional data objects.
    while isinstance(reply, dict):
        url = reply.get("result_url") or reply.get("image_url")
        url = url or (reply.get("content") or {}).get("image_url")
        items = (reply.get("result") or {}).get("images")
        if not url and items:
            url = items[0].get("url")
        if url:
            return url[0] if isinstance(url, list) else url
        reply = reply.get("data")
    sys.exit("No image URL in task response")


def main():
    poll_url = ENDPOINT + "/" + task_id(request(ENDPOINT, BODY))
    print(f"Polling {poll_url}", file=sys.stderr)
    for _ in range(180):
        time.sleep(5)
        url = result_url(request(poll_url))
        if url:
            print(url)
            return
    sys.exit("Polling timed out")


if __name__ == "__main__":
    main()
