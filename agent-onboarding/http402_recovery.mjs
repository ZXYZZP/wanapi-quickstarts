// Node 18+. Keep credentials in memory. Use a local keychain or encrypted store in production.
const env = process.env;
const site = env.WANAPI_SITE || "global";
const format = env.WANAPI_FORMAT || "openai";
const key = env.WANAPI_KEY;
const setup = env.WANAPI_SETUP_TOKEN;
const maxSeconds = Number(env.WANAPI_MAX_POLL_SECONDS || 300);

class Stop extends Error {}

function apiBase() {
  if (!["global", "cn"].includes(site)) throw new Stop("Choose WANAPI_SITE=global or cn.");
  const origin = site === "global" ? "https://api.wanapi.ai" : "https://api.wanapis.com";
  const url = new URL(env.WANAPI_BASE_URL || origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash || !/^\/(v1\/?)?$/.test(url.pathname)) {
    throw new Stop("Use an HTTPS API base or a loopback mock.");
  }
  return url.origin + "/v1";
}

function publicText(text) {
  if (typeof text !== "string" || text.includes(key) || (setup && text.includes(setup))) {
    throw new Stop("Unsafe gateway response.");
  }
  return text;
}

function safeLink(value, prefix) {
  return typeof value === "string" && value.startsWith(prefix) &&
    !/[^!-~]|\\/.test(value) && new URL(value).href.startsWith(prefix);
}

function showPayment(payment) {
  const { order_id: id, topup_url: link, qr_image_url: image, qr_ascii: qr } = payment;
  const prefix = site === "global" ? "https://checkout.stripe.com/" : "https://pay.wanapis.com/";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(publicText(id)) || !safeLink(link, prefix) ||
      (image !== undefined && (site !== "cn" || !safeLink(image, prefix + "qr/"))) ||
      (qr !== undefined && (site !== "cn" || typeof qr !== "string" || /[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(qr)))) {
    throw new Stop("Unsafe order or topup_url.");
  }
  console.error("Review and confirm payment yourself at the hosted checkout.");
  console.error("order_id=%s\ntopup_url=%s", id, publicText(link));
  return id;
}

function retrySeconds(response) {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  return Math.max(0, (Date.parse(value) - Date.now()) / 1000) || 0;
}

async function waitForPayment(base, id, response) {
  const deadline = performance.now() + maxSeconds * 1000;
  for (let delay = 3; ; delay = Math.min(15, delay * 2)) {
    const wait = Math.max(delay, retrySeconds(response)) * 1000;
    if (performance.now() + wait >= deadline || wait > 2147483647) break;
    await new Promise(resolve => setTimeout(resolve, wait));
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) break;
    response = await fetch(base + "/agent/orders/" + id, {
      headers: { Authorization: "Bearer " + key, "X-WanAPI-Site": site },
      redirect: "error", signal: AbortSignal.timeout(Math.min(30000, remaining)),
    });
    if (response.status === 429) {
      await response.body?.cancel();
      continue;
    }
    if (response.status !== 200) throw new Stop("Order lookup failed. No retry.");
    const order = await response.json();
    if (order.order_id !== undefined && order.order_id !== id) throw new Stop("Order ID mismatch.");
    if (order.status === "paid" && order.can_resume === true) return;
    if (order.status !== "pending") throw new Stop("Order cannot resume. No retry.");
  }
  throw new Stop("Polling time limit reached. Check the existing order before paying again.");
}

async function main() {
  const base = apiBase();
  if (!key) throw new Stop("Provide WANAPI_KEY through your secret manager.");
  if (!["openai", "anthropic"].includes(format)) throw new Stop("Choose WANAPI_FORMAT=openai or anthropic.");
  if (!Number.isSafeInteger(maxSeconds) || maxSeconds <= 0) throw new Stop("Invalid polling timeout.");

  const anthropic = format === "anthropic";
  const endpoint = base + (anthropic ? "/messages" : "/chat/completions");
  const headers = {
    "Content-Type": "application/json", "X-WanAPI-Payment": "v0", "X-WanAPI-Site": site,
    ...(anthropic ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : { Authorization: "Bearer " + key }),
    ...(setup && { "X-WanAPI-Setup": setup }),
  };
  const body = JSON.stringify({
    model: anthropic ? "claude-sonnet-5-6" : "gpt-6.3",
    max_tokens: 64, messages: [{ role: "user", content: "Say hello in one short sentence." }],
  });
  const send = () => fetch(endpoint, {
    method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(60000),
  });

  let response = await send();
  if (response.status === 402) {
    const { error } = await response.json();
    if (error?.code !== "insufficient_user_quota" || !error.payment) {
      throw new Stop("HTTP 402 without a recoverable wallet order. No retry.");
    }
    const id = showPayment(error.payment);
    await waitForPayment(base, id, response);
    response = await send(); // The only retry, for a gateway rejection before generation.
  }

  if (response.status === 403) throw new Stop("HTTP 403. Check token limits and 402 availability. No retry.");
  if (response.status === 402) throw new Stop("HTTP 402 after one retry. Stopping to avoid duplicate charges.");
  if (response.status !== 200) throw new Stop("Model request failed. No further calls.");
  const result = await response.json();
  const text = anthropic ? result.content.filter(block => block.type === "text").map(block => block.text).join("\n")
                         : result.choices[0].message.content;
  console.log(publicText(text));
}

try {
  await main();
} catch (error) {
  // Fetch errors and raw error bodies may echo sensitive headers.
  console.error(error instanceof Stop ? error.message : "Request failed or invalid response. Stopping.");
  process.exitCode = 1;
}
