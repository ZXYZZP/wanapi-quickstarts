"""Open one anonymous account. Only a human can confirm the hosted payment."""
import json
import os
import re
import secrets
import time
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

SITES = {
    "global": ("https://api.wanapi.ai/v1", "USD", (510, 1050, 1950)),
    "cn": ("https://api.wanapis.com/v1", "CNY", (1000, 3000, 5000)),
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # Never forward credentials to a redirect target.


def request(opener, url, headers, body=None, timeout=30):
    data = None
    if body is not None:
        headers = {**headers, "Content-Type": "application/json"}
        data = json.dumps(body).encode()
    with opener.open(Request(url, data=data, headers=headers), timeout=timeout) as response:
        return json.load(response), response.headers.get("Retry-After")


def retry_seconds(value):
    if value and value.isdigit():
        return int(value)
    if value:
        try:
            return parsedate_to_datetime(value).timestamp() - time.time()
        except (ValueError, TypeError, OverflowError):
            pass
    return 0


def poll(opener, url, auth, order_id, max_seconds, retry_after):
    deadline = time.monotonic() + max_seconds
    delay = 3
    while True:
        wait = max(delay, retry_seconds(retry_after))
        if time.monotonic() + wait >= deadline:
            break
        time.sleep(wait)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            order, retry_after = request(opener, url, auth, timeout=min(30, remaining))
        except HTTPError as error:
            if error.code != 429:
                raise
            retry_after = error.headers.get("Retry-After")
        else:
            if order.get("order_id", order_id) != order_id:
                raise SystemExit("Order ID mismatch.")
            if order.get("status") == "paid" and order.get("can_resume") is True:
                print("status=paid can_resume=true")
                return
            if order.get("status") != "pending":
                raise SystemExit("Order cannot resume. Check its status before continuing.")
        delay = min(15, delay * 2)
    raise SystemExit("Polling time limit reached. Check the existing order before paying again.")


def safe_link(value, prefix):
    # A literal slash after the host excludes lookalikes, userinfo and ports.
    return (isinstance(value, str) and value.startswith(prefix)
            and not re.search(r"[^!-~]|\\", value)
            and not re.search(r"/(?:\.|%2e){1,2}(?:/|[?#]|$)", value, re.I))


def show_checkout(order, site, credentials):
    order_id = order.get("order_id")
    checkout = order.get("checkout_url")
    prefix = "https://checkout.stripe.com/" if site == "global" else "https://pay.wanapis.com/"
    if not isinstance(order_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", order_id):
        raise SystemExit("Invalid order_id.")
    if not safe_link(checkout, prefix):
        raise SystemExit("Unsafe checkout_url.")
    qr = ""
    if site == "cn":
        if not safe_link(order.get("qr_image_url"), prefix + "qr/"):
            raise SystemExit("Unsafe qr_image_url.")
        qr = order.get("qr_ascii")
        if (not isinstance(qr, str) or not qr.strip() or len(qr.encode()) > 16384
                or re.search(r"[\x00-\x09\x0b-\x1f\x7f-\x9f]", qr)):
            raise SystemExit("Unsafe qr_ascii.")
    elif "qr_ascii" in order or "qr_image_url" in order:
        raise SystemExit("Unexpected QR code for Stripe.")
    if any(secret in field for secret in credentials for field in (checkout, order_id, qr)):
        raise SystemExit("Unsafe checkout response.")
    print(f"order_id={order_id}\ncheckout_url={checkout}")
    if qr:
        print(qr)
    print("Please review and confirm payment yourself at the hosted checkout.", flush=True)
    return order_id


def main():
    site = os.getenv("WANAPI_SITE") or "global"
    if site not in SITES:
        raise SystemExit("WANAPI_SITE must be global or cn.")
    base, currency, tiers = SITES[site]
    base = (os.getenv("WANAPI_BASE_URL") or base).rstrip("/")
    if not re.fullmatch(r"(?:https://[\w.-]+|https?://(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d+)?(?:/v1)?", base):
        raise SystemExit("Use an HTTPS API base or a loopback mock.")
    if not base.endswith("/v1"):
        base += "/v1"
    amount = int(os.getenv("WANAPI_TOPUP_AMOUNT") or tiers[0])
    max_seconds = int(os.getenv("WANAPI_MAX_POLL_SECONDS") or 300)
    if amount not in tiers or max_seconds <= 0:
        raise SystemExit("Choose a valid site tier and a positive polling timeout.")

    opener = build_opener(NoRedirect())
    install = {"X-WanAPI-Site": site, "X-Agent-Install-Id": secrets.token_hex(16)}
    account, _ = request(opener, base + "/agent/onboard",
                         {**install, "Idempotency-Key": secrets.token_hex(32)}, {})
    # Memory only. Production clients must use a local keychain or encrypted store.
    key, setup = account["api_key"], account["setup_token"]
    if account.get("site", site) != site or not all(
            isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9_.~-]+", v) for v in (key, setup)):
        raise SystemExit("Invalid onboarding response.")
    auth = {"Authorization": "Bearer " + key, "X-WanAPI-Site": site}
    models, _ = request(opener, base + "/models", auth)
    if not isinstance(models.get("data"), list):
        raise SystemExit("Model discovery failed.")

    order, retry_after = request(opener, base + "/agent/topup", {
        **install, **auth, "X-WanAPI-Setup": setup, "Idempotency-Key": secrets.token_hex(32),
    }, {"amount": amount, "currency": currency})
    if (order.get("site", site) != site or order.get("status", "pending") != "pending"
            or order.get("amount", amount) != amount or order.get("currency", currency) != currency):
        raise SystemExit("Top-up does not match the request.")
    order_id = show_checkout(order, site, (key, setup))
    poll(opener, base + "/agent/orders/" + order_id, auth, order_id, max_seconds, retry_after)


if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        raise SystemExit(f"Gateway returned HTTP {error.code}.") from None
    except Exception:
        # Raw exceptions and server error bodies can include private headers.
        raise SystemExit("Check configuration, connectivity and gateway response.") from None
