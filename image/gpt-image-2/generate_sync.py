import argparse
import base64
import json
import os
import sys
from pathlib import Path
from urllib.request import Request, urlopen

DEFAULT_BASE = "https://api.wanapis.com/v1" if os.getenv("WANAPI_SITE") == "cn" else "https://api.wanapi.ai/v1"
BASE = (os.getenv("WANAPI_BASE_URL") or DEFAULT_BASE).rstrip("/")
BODY = {
    "model": "gpt-image-2",
    "prompt": "A paper lighthouse on a folded blue sea, photographed from above.",
    "size": "1024x1024",
    "n": 1,
}


def save_image(reply, output):
    items = reply.get("data")
    if not items or not isinstance(items[0], dict):
        sys.exit("No image in generation response")
    image = items[0]
    if image.get("b64_json"):
        png = base64.b64decode(image["b64_json"], validate=True)
        Path(output).write_bytes(png)
        print(output)
    elif image.get("url"):
        print(image["url"])
    else:
        sys.exit("No b64_json or URL in generation response")


def main():
    parser = argparse.ArgumentParser(description="Generate one PNG synchronously.")
    parser.add_argument("-o", "--output", default=os.getenv("WANAPI_OUTPUT") or "gpt-image-2.png")
    args = parser.parse_args()
    headers = {
        "Authorization": "Bearer " + os.environ["WANAPI_KEY"],
        "Content-Type": "application/json",
    }
    request = Request(BASE + "/images/generations", data=json.dumps(BODY).encode(), headers=headers)
    with urlopen(request, timeout=600) as response:
        save_image(json.load(response), args.output)


if __name__ == "__main__":
    main()
