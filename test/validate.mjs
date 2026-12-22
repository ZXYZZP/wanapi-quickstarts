import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "wanapi-"));
after(() => rmSync(temp, { recursive: true, force: true }));

function listFiles(dir = "") {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isFile()) return [path];
    if (!entry.isDirectory() || [".git", "node_modules", "__pycache__"].includes(entry.name)) return [];
    return listFiles(path);
  });
}

const files = listFiles();
const sources = suffix => files.filter(file => file.endsWith(suffix));
const env = {
  ...process.env, WANAPI_KEY: randomBytes(24).toString("hex"), WANAPI_BASE_URL: "", WANAPI_MODEL: "",
  WANAPI_SETUP_TOKEN: "", WANAPI_SITE: "", WANAPI_FORMAT: "", WANAPI_MAX_POLL_SECONDS: "", WANAPI_TOPUP_AMOUNT: "",
  PYTHONPYCACHEPREFIX: join(temp, "pycache"), GOCACHE: join(temp, "go-cache"),
  GOTOOLCHAIN: "local", GOPROXY: "off", GOSUMDB: "off", GOTELEMETRY: "off",
};

function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd: root, env, encoding: "utf8", ...options }).trim();
}

test("Bash syntax", () => {
  for (const file of sources(".sh")) run("bash", ["-n", file]);
});

test("Python syntax", () => {
  run("python3", ["-m", "py_compile", ...sources(".py")]);
});

test("JavaScript syntax", () => {
  for (const file of sources(".mjs")) run(process.execPath, ["--check", file]);
});

test("Go formatting and vet", t => {
  if (spawnSync("go", ["version"], { env }).error?.code === "ENOENT") {
    return t.skip("Go is not installed");
  }
  const goFiles = sources(".go");
  assert.equal(run("gofmt", ["-l", ...goFiles]), "");
  for (const file of goFiles) run("go", ["vet", file]);
});

test("repository contains no retired IDs, old status host or obsolete payment terms", () => {
  // Split literals so this file can be scanned as well.
  const forbidden = [
    "gpt-" + "5.5", "claude-sonnet-" + "4.7", "gemini-" + "3.5-flash",
    "uptime." + "wanapis.com", "coin" + "base", "usd" + "c",
  ];
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8").toLowerCase();
    for (const term of forbidden) assert.ok(!text.includes(term), `${file} contains ${term}`);
  }
});

test("local Markdown links resolve from the containing document", () => {
  for (const file of sources(".md")) {
    const markdown = readFileSync(join(root, file), "utf8");
    for (const [, target] of markdown.matchAll(/\]\(<?([^\s)>]+)>?(?:\s+"[^"]*")?\)/g)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) continue;
      const path = decodeURIComponent(target.split(/[?#]/)[0]);
      const destination = join(root, path.startsWith("/") ? "" : dirname(file), path);
      assert.ok(destination.startsWith(root) && existsSync(destination), `${file} links to missing ${target}`);
    }
  }
});

const globalBase = "https://api.wanapi.ai/v1";
const customBase = "https://gateway.invalid/v1";
const result = "https://media.invalid/output";
const examples = [
  ["video/seedance-2.6", "/video/generations", {
    model: "seedance-2.6", duration: 5, resolution: "720p", aspect_ratio: "adaptive", generate_audio: true,
  }],
  ["video/kling-v4", "/video/generations", {
    model: "kling-v4", duration: 5, resolution: "720p", aspect_ratio: "16:9",
  }],
  ["image/seedream-5.5", "/images/tasks", {
    model: "seedream-5-5", size: "1K", n: 1, output_format: "png",
  }],
];

// Replace urlopen before loading the script, including any import-time bindings.
const pythonMock = `
import io, json, os, runpy, sys
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch

calls = []
def respond(req, **kwargs):
    assert req.get_header("Authorization") == "Bearer " + os.environ["WANAPI_KEY"]
    calls.append([req.get_method(), req.full_url])
    if req.data is not None:
        assert req.get_header("Content-type") == "application/json"
        calls[-1].append(json.loads(req.data))
    return io.BytesIO(json.dumps(next(replies)).encode())

with patch("urllib.request.urlopen", respond), patch("time.sleep"), redirect_stderr(io.StringIO()):
    example = runpy.run_path(sys.argv[1])
    for submission, completed in json.load(sys.stdin):
        replies = iter([submission, {"data": {"status": "IN_PROGRESS", "result_url": "too-early"}}, completed])
        calls.clear()
        output = io.StringIO()
        with redirect_stdout(output):
            example["main"]()
        print(json.dumps([calls, output.getvalue().strip()]))

    for parse, payload in [
        ("task_id", {"data": []}),
        ("result_url", {"data": {"status": "FAILURE", "result_url": "error-page"}}),
        ("result_url", {"status": "completed"}),
    ]:
        try:
            example[parse](payload)
        except SystemExit as error:
            assert error.code
        else:
            raise AssertionError(payload)
`;

// Shell functions intercept both cURL calls. No server or real API key is needed.
const shellMock = `
sleep() { :; }
curl() {
  [[ "$*" == *" -H @-"* && "$*" != *"$WANAPI_KEY"* ]] || return 1
  [[ "$(cat)" == "Authorization: Bearer $WANAPI_KEY" ]] || return 1
  if [[ "$*" == *" -d "* ]]; then
    [[ "$*" == *" $ENDPOINT "* && "$*" == *"Content-Type: application/json"* ]] || return 1
    printf '%s' "\${!#}" > "$BODY_FILE"
    echo '{"data":{"task_id":"task-1"}}'
  else
    [[ "\${!#}" == "$ENDPOINT/task-1" ]] || return 1
    echo "$COMPLETED"
  fi
}
source "$0"
`;

function checkBody({ prompt, ...body }, expected) {
  assert.equal(typeof prompt, "string");
  assert.ok(prompt.trim());
  assert.deepEqual(body, expected);
}

test("chat cURL reads the Bearer header from stdin", () => {
  const mock = `
    curl() {
      [[ "$*" == *" -H @-"* && "$*" != *"$WANAPI_KEY"* ]] || return 1
      [[ "$(cat)" == "Authorization: Bearer $WANAPI_KEY" ]] || return 1
      echo '{"choices":[{"message":{"content":"Hello!"}}]}'
    }
    source "$0"
  `;
  const { status, stdout, stderr } = runPrivate("bash", ["-c", mock, "curl/chat.sh"], {});
  assert.equal(status, 0);
  assert.equal(stdout.trim(), "Hello!");
  assert.equal(stderr, "");
});

for (const [dir, path, expected] of examples) {
  const kind = dir.split("/")[0];
  const nested = { result: { [kind + "s"]: [{ url: [result] }] } };
  const cases = [
    [{ task_id: "task-1" }, { status: "completed", result_url: result }],
    [{ id: "task-1" }, { status: "succeeded", content: { [kind + "_url"]: result } }],
    [{ data: { task_id: "task-1" } }, { data: { status: "SUCCESS", [kind + "_url"]: result } }],
    [{ data: [{ task_id: "task-1" }] }, { data: { status: "SUCCESS", data: { data: nested } } }],
    [{ data: "task-1" }, { data: { status: "SUCCESS", result_url: result } }],
    [{ task_id: "task-1" }, { data: { status: "SUCCESS", data: { content: { [kind + "_url"]: result } } } }],
  ];

  test(`${dir} Python request, polling, envelopes and errors`, () => {
    for (const base of [globalBase, customBase]) {
      const lines = run("python3", ["-I", "-B", "-c", pythonMock, dir + "/generate.py"], {
        input: JSON.stringify(cases),
        env: base === globalBase ? env : { ...env, WANAPI_BASE_URL: base + "/" },
      }).split("\n");
      assert.equal(lines.length, cases.length);
      for (const line of lines) {
        const [calls, output] = JSON.parse(line);
        const body = calls[0].pop();
        checkBody(body, expected);
        const endpoint = base + path;
        const poll = ["GET", endpoint + "/task-1"];
        assert.deepEqual(calls, [["POST", endpoint], poll, poll]);
        assert.equal(output, result);
      }
    }
  });

  test(`${dir} cURL request and polling`, () => {
    const bodyFile = join(temp, expected.model + ".json");
    const output = run("bash", ["-c", shellMock, dir + "/generate.sh"], {
      env: {
        ...env, WANAPI_BASE_URL: customBase + "/", ENDPOINT: customBase + path,
        BODY_FILE: bodyFile, COMPLETED: JSON.stringify(cases[3][1]),
      },
      stdio: "pipe",
    });
    checkBody(JSON.parse(readFileSync(bodyFile, "utf8")), expected);
    assert.equal(output, result);
  });
}

const agentDir = "agent-onboarding";
test("agent quickstart files are present and all cURL examples keep headers off argv", () => {
  for (const file of ["README.md", "bootstrap.py", "bootstrap.sh", "http402_recovery.mjs"]) {
    assert.ok(files.includes(join(agentDir, file)), file);
  }
  assert.ok(statSync(join(root, agentDir, "bootstrap.sh")).mode & 0o111);
  for (const file of sources(".sh")) {
    const source = readFileSync(join(root, file), "utf8");
    assert.match(source, /^set \+x\nset -euo pipefail$/m);
    const commands = source.replace(/^\s*#.*$/gm, "").replace(/\\\n/g, " ");
    assert.match(commands, /printf [^|]+\|\s*curl -fsS -H @-/);
    for (const [, args] of commands.matchAll(/\bcurl\s+([^|\n]+)/g)) {
      assert.match(args, /-H @-/);
      assert.doesNotMatch(args, /\$(?:\{)?(?:key|setup|auth|WANAPI_KEY)\b|Authorization:|X-WanAPI-Setup:/i);
    }
  }
});

// Intercept urllib below the redirect handler and run the actual CLI entry point.
// Generate secrets inside the child and keep even failing assertions free of them.
const bootstrapMock = String.raw`
import io, json, os, re, runpy, secrets, sys
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch
from urllib.error import HTTPError

case = sys.argv[1]
cn = case in ("cn", "ansi", "image")
site = "cn" if cn else "global"
base = "https://api.wanapis.com/v1" if cn else "https://api.wanapi.ai/v1"
settings = {"WANAPI_SITE": site} if cn else {}
if case == "override":
    base = "http://127.0.0.1:8123/v1"
    settings.update(WANAPI_BASE_URL=base + "/", WANAPI_TOPUP_AMOUNT="1950")
if case == "timeout":
    settings["WANAPI_MAX_POLL_SECONDS"] = "5"
key, setup = secrets.token_hex(24), secrets.token_hex(32)
order_id = "ord_" + "1" * 32
checkout = "https://pay.wanapis.com/c/test" if cn else "https://checkout.stripe.com/c/pay/test"
order = {"order_id": order_id, "checkout_url": checkout, "status": "pending"}
if cn:
    order.update(qr_image_url="https://pay.wanapis.com/qr/test.png", qr_ascii="██  ██\n  ██  ")
if case == "ansi":
    order["qr_ascii"] += "\x1b[31m"
if case == "image":
    order["qr_image_url"] = "https://pay.wanapis.com/qr/%2e%2e/fake"
if case == "malicious":
    order["checkout_url"] = "https://checkout.stripe.com@attacker.invalid/pay"
if case == "reflected":
    order["checkout_url"] += "?debug=" + setup

calls, waits, ids, installs = [], [], [], []
def respond(self, req, **kwargs):
    path = req.full_url[len(base):]
    headers = {name.lower(): value for name, value in req.header_items()}
    assert req.full_url.startswith(base + "/")
    assert req.get_method() == ("POST" if path in ("/agent/onboard", "/agent/topup") else "GET")
    assert headers.get("authorization") == (None if path == "/agent/onboard" else "Bearer " + key)
    assert headers.get("x-wanapi-setup") == (setup if path == "/agent/topup" else None)
    if req.data is not None:
        assert headers["content-type"] == "application/json"
        assert headers["x-wanapi-site"] == site
        ids.append(headers["idempotency-key"])
        installs.append(headers["x-agent-install-id"])
        assert re.fullmatch("[0-9a-f]{64}", ids[-1])
        assert re.fullmatch("[0-9a-f]{32}", installs[-1])
    calls.append(path)
    retry = {}
    if path == "/agent/onboard":
        data = {"api_key": key, "setup_token": setup, "site": site}
    elif path == "/models":
        data = {"data": [{"id": "gpt-6.3"}]}
    elif path == "/agent/topup":
        amount = 1000 if cn else (1950 if case == "override" else 510)
        assert json.loads(req.data) == {"amount": amount, "currency": "CNY" if cn else "USD"}
        data = order
    else:
        assert path == "/agent/orders/" + order_id and len(calls) <= 9
        if case == "rate" and len(calls) == 4:
            raise HTTPError(req.full_url, 429, key, {"Retry-After": "20"}, None)
        paid = len(calls) == (9 if case == "rate" else 5)
        data = {"status": "paid" if paid else "pending", "order_id": order_id,
                "can_resume": paid, "debug": key + setup}
        if case == "blocked" and paid:
            data["can_resume"] = "true"
        if len(calls) == 4:
            retry = {"Retry-After": "9"}
    reply = io.BytesIO(json.dumps(data).encode())
    reply.headers = retry
    return reply

out, err = io.StringIO(), io.StringIO()
with patch.dict(os.environ, settings, clear=True), patch("urllib.request.OpenerDirector.open", respond), \
        patch("time.sleep", waits.append), redirect_stdout(out), redirect_stderr(err):
    try:
        runpy.run_path("agent-onboarding/bootstrap.py", run_name="__main__")
    except SystemExit as error:
        assert error.code
        err.write(str(error.code))

output = out.getvalue() + err.getvalue()
assert all(secret not in output for secret in [key, setup, *ids])
assert len(set(ids)) == 2 and len(set(installs)) == 1
assert calls[:3] == ["/agent/onboard", "/models", "/agent/topup"]
if case in ("malicious", "ansi", "image", "reflected"):
    assert len(calls) == 3 and not waits and not out.getvalue() and "Unsafe" in err.getvalue()
    assert "\x1b" not in output and "attacker.invalid" not in output
else:
    assert checkout in output and order_id in output
    if cn:
        assert order["qr_ascii"] in output
    if case == "timeout":
        assert waits == [3] and "time limit" in output
    else:
        assert waits == ([3, 20, 12, 15, 15, 15] if case == "rate" else [3, 9])
        if case == "blocked":
            assert "cannot resume" in output and "can_resume=true" not in output
        else:
            assert not err.getvalue() and "status=paid can_resume=true" in output
`;

for (const scenario of ["global", "cn", "override", "malicious", "ansi", "image", "reflected", "rate", "timeout", "blocked"]) {
  test(`bootstrap.py · ${scenario}`, () => {
    run("python3", ["-I", "-B", "-", scenario], { input: bootstrapMock });
  });
}

// Replace fetch and the polling timer before importing the Node CLI. Record only
// request names and delays, never bodies, URLs from errors or secret headers.
const recoveryMock = `
const { WANAPI_KEY: key, WANAPI_SETUP_TOKEN: setup, SCENARIO: scenario } = process.env;
const anthropic = process.env.WANAPI_FORMAT === "anthropic";
const cn = process.env.WANAPI_SITE === "cn";
const base = cn ? "https://api.wanapis.com/v1" : "https://api.wanapi.ai/v1";
const id = "ord_" + "a".repeat(32);
const payment = {
  order_id: id,
  topup_url: cn ? "https://pay.wanapis.com/c/test" : "https://checkout.stripe.com/c/pay/test",
  ...(cn && { qr_image_url: "https://pay.wanapis.com/qr/test.png" }),
};
if (scenario === "malicious") payment.topup_url = "https://checkout.stripe.com.attacker.invalid/pay";
if (scenario === "wrong-site") payment.topup_url = "https://checkout.stripe.com/c/pay/test";
if (scenario === "reflected") payment.topup_url += "?key=" + key;
const error = { code: "insufficient_user_quota", payment, message: key + setup };
if (scenario === "no-order") delete error.payment;
if (scenario === "wrong-code") error.code = "token_limit";
const reply = (status, body, headers) => new Response(JSON.stringify(body), { status, headers });
const calls = [], waits = [];
let original, polls = 0;
globalThis.setTimeout = (done, ms) => { waits.push(ms); done(); };
globalThis.fetch = async (url, options) => {
  const headers = new Headers(options.headers);
  if (calls.length >= 4 || options.redirect !== "error") throw Error("Unexpected request");
  if (options.method === "POST") {
    calls.push("POST");
    const body = JSON.parse(options.body);
    if (url !== base + (anthropic ? "/messages" : "/chat/completions") ||
        headers.get("x-wanapi-payment") !== "v0" ||
        headers.get("x-wanapi-setup") !== (setup || null) ||
        !body.messages[0].content ||
        (anthropic ? headers.get("x-api-key") !== key || !headers.has("anthropic-version") ||
                     body.model !== "claude-sonnet-5-6" || !body.max_tokens
                   : headers.get("authorization") !== "Bearer " + key || body.model !== "gpt-6.3")) {
      throw Error("Invalid model request");
    }
    if (scenario === "403") return reply(403, { error });
    if (original && original !== options.body) throw Error("Request body changed");
    if (scenario !== "200" && (!original || scenario === "still-402")) {
      original = options.body;
      return reply(402, { ...(anthropic && { type: "error" }), error });
    }
    const text = scenario === "echo" ? key + setup : "Hello!";
    return reply(200, anthropic ? { content: [{ type: "text", text }] } :
                                 { choices: [{ message: { content: text } }], debug: key });
  }
  calls.push("GET");
  if ((options.method || "GET") !== "GET" || url !== base + "/agent/orders/" + id ||
      headers.get("authorization") !== "Bearer " + key || headers.has("x-wanapi-setup")) {
    throw Error("Invalid order request");
  }
  if (++polls === 1) return reply(200, { status: "pending", can_resume: false }, { "Retry-After": "8" });
  return reply(200, { order_id: id, status: "paid", can_resume: scenario === "blocked" ? "true" : true });
};
await import("./agent-onboarding/http402_recovery.mjs");
console.log(JSON.stringify({ calls, waits }));
`;

function runPrivate(command, args, settings, input) {
  const childEnv = { ...env, ...settings };
  const child = spawnSync(command, args, { cwd: root, env: childEnv, input, encoding: "utf8", timeout: 10000 });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  for (const secret of [childEnv.WANAPI_KEY, childEnv.WANAPI_SETUP_TOKEN].filter(Boolean)) {
    assert.ok(!child.stdout.includes(secret) && !child.stderr.includes(secret), "Credential in CLI output");
  }
  return child;
}

for (const [scenario, format, site, expected, message] of [
  ["200", "openai", "global", ["POST"]],
  ["success", "openai", "global", ["POST", "GET", "GET", "POST"]],
  ["success", "anthropic", "cn", ["POST", "GET", "GET", "POST"]],
  ["still-402", "anthropic", "global", ["POST", "GET", "GET", "POST"], /402 after one retry/],
  ["403", "openai", "global", ["POST"], /403/],
  ["wrong-code", "openai", "global", ["POST"], /without a recoverable/],
  ["no-order", "anthropic", "cn", ["POST"], /without a recoverable/],
  ["malicious", "openai", "global", ["POST"], /Unsafe/],
  ["wrong-site", "anthropic", "cn", ["POST"], /Unsafe/],
  ["reflected", "openai", "global", ["POST"], /Unsafe/],
  ["blocked", "openai", "global", ["POST", "GET", "GET"], /cannot resume/],
  ["echo", "openai", "global", ["POST", "GET", "GET", "POST"], /Unsafe/],
]) {
  test(`http402_recovery.mjs · ${format} ${scenario}`, () => {
    const { status, stdout, stderr } = runPrivate(process.execPath, ["--input-type=module"], {
      SCENARIO: scenario, WANAPI_SITE: site, WANAPI_FORMAT: format,
      WANAPI_SETUP_TOKEN: format === "anthropic" ? randomBytes(32).toString("hex") : "",
    }, recoveryMock);
    const lines = stdout.trimEnd().split("\n");
    const { calls, waits } = JSON.parse(lines.pop());
    assert.deepEqual(calls, expected);
    assert.deepEqual(waits, expected.length > 1 ? [3000, 8000] : []);
    assert.equal(status, message ? 1 : 0);
    assert.deepEqual(lines, message ? [] : ["Hello!"]);
    if (message) assert.match(stderr, message);
    if (expected.length === 1) assert.doesNotMatch(stderr, /https?:\/\//);
    else assert.ok(stderr.includes(site === "cn" ? "https://pay.wanapis.com/" : "https://checkout.stripe.com/"));
  });
}

// Real Bash, jq and openssl. Only cURL and sleep are replaced.
const bashBootstrapMock = `
polls=0
sleep() { polls=$((polls + 1)); }
curl() {
  local headers
  headers=$(cat)
  [[ "$*" == *" -H @-"* && "$*" != *"$WANAPI_KEY"* && "$*" != *"$WANAPI_SETUP_TOKEN"* ]] || return 1
  case "\${!#}" in
    "$EXPECTED_BASE/agent/onboard")
      [[ "$headers" != *Authorization* && "$headers" == *"Idempotency-Key: "* ]] || return 1
      printf '{"api_key":"%s","setup_token":"%s"}' "$WANAPI_KEY" "$WANAPI_SETUP_TOKEN"
      return ;;
  esac
  [[ "$headers" == *"Authorization: Bearer $WANAPI_KEY"* ]] || return 1
  case "\${!#}" in
    "$EXPECTED_BASE/models") echo '{"data":[]}' ;;
    "$EXPECTED_BASE/agent/topup")
      [[ "$headers" == *"X-WanAPI-Setup: $WANAPI_SETUP_TOKEN"* && "$headers" == *"Idempotency-Key: "* ]] || return 1
      printf '%s' "$MOCK_ORDER" ;;
    "$EXPECTED_BASE/agent/orders/ord_test")
      [[ "$headers" != *"X-WanAPI-Setup"* ]] || return 1
      case "$polls" in
        1) echo '{"status":"pending","can_resume":false}' ;;
        2) echo '{"status":"paid","can_resume":true}' ;;
        *) return 1 ;;
      esac ;;
    *) return 1 ;;
  esac
}
source "$0"
`;

test("bootstrap.sh sends credentials only on stdin and validates checkout before polling", t => {
  for (const tool of ["jq", "openssl"]) {
    if (spawnSync(tool, ["--version"], { env }).error?.code === "ENOENT") return t.skip(tool + " is not installed");
  }
  const stripe = { order_id: "ord_test", checkout_url: "https://checkout.stripe.com/c/pay/test" };
  const alipay = {
    order_id: "ord_test", checkout_url: "https://pay.wanapis.com/c/test",
    qr_image_url: "https://pay.wanapis.com/qr/test.png", qr_ascii: "██  ██\n  ██  ",
  };
  for (const [site, order, valid] of [
    ["global", stripe, true], ["cn", alipay, true],
    ["global", { ...stripe, checkout_url: "https://checkout.stripe.com.attacker.invalid/pay" }, false],
    ["cn", { ...alipay, qr_ascii: "\x1b[31m" }, false],
    ["cn", { ...alipay, qr_image_url: "https://pay.wanapis.com/qr/../fake" }, false],
  ]) {
    const base = site === "cn" ? "http://127.0.0.1:8123/v1" : globalBase;
    const { status, stdout, stderr } = runPrivate("bash", ["-c", bashBootstrapMock, agentDir + "/bootstrap.sh"], {
      WANAPI_SITE: site, WANAPI_SETUP_TOKEN: randomBytes(32).toString("hex"),
      WANAPI_BASE_URL: site === "cn" ? base + "/" : "", EXPECTED_BASE: base, MOCK_ORDER: JSON.stringify(order),
    });
    assert.equal(status, valid ? 0 : 1);
    if (valid) {
      assert.ok(stdout.includes(order.checkout_url));
      assert.match(stdout, /order_id=ord_test[\s\S]*status=pending\nstatus=paid/);
      assert.equal(stderr, "");
    } else {
      assert.equal(stdout, "");
      assert.match(stderr, /Unsafe checkout/);
    }
  }
});
