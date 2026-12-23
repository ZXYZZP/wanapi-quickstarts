import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { estimateAndGenerate, serverOptions } from "../mcp/estimate_and_generate.mjs";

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
    "gemini-" + "2.5-pro", "flux-3.1-" + "video", "500" + "+",
    "gpt" + "专用", "gpt" + "特价", "比官方" + "快", "100%" + " 可用",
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
const mainlandBase = "https://api.wanapis.com/v1";
const customBase = "https://gateway.invalid/v1";
const result = "https://media.invalid/output";

const mcpServer = {
  command: "npx", args: ["-y", "--package=@wanapis/mcp@0.3.0", "wanapis-mcp"],
  env: { WANAPIS_BASE_URL: globalBase },
};

test("MCP templates pin the same server and contain no key values", () => {
  const read = name => readFileSync(join(root, "mcp", name), "utf8");
  assert.deepEqual(JSON.parse(read("cursor.mcp.json")), { mcpServers: { wanapis: mcpServer } });
  const toml = read("codex.config.toml");
  const parsed = run("python3", ["-I", "-B", "-c", [
    "import json, sys",
    "if sys.version_info >= (3, 11):",
    "    import tomllib",
    "    print(json.dumps(tomllib.loads(sys.stdin.read())))",
  ].join("\n")], { input: toml });
  if (parsed) {
    assert.deepEqual(JSON.parse(parsed), {
      mcp_servers: { wanapis: { ...mcpServer, env_vars: ["WANAPIS_API_KEY"] } },
    });
  } else {
    // Python < 3.11 has no tomllib. Accept only the known, secret-free template.
    assert.deepEqual(toml.trim().split(/\r?\n/), [
      "[mcp_servers.wanapis]", 'command = "npx"',
      'args = ["-y", "--package=@wanapis/mcp@0.3.0", "wanapis-mcp"]',
      'env_vars = ["WANAPIS_API_KEY"]', 'env = { WANAPIS_BASE_URL = "https://api.wanapi.ai/v1" }',
    ]);
  }
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.type, "module");
  assert.ok(pkg.dependencies["@modelcontextprotocol/sdk"]);
  assert.deepEqual(serverOptions({}), { ...mcpServer, env: { ...mcpServer.env, WANAPI_API_KEY: "" } });
  for (const key of ["WANAPIS_API_KEY", "WANAPI_API_KEY", "WANAPI_KEY"]) {
    const options = serverOptions({ [key]: env.WANAPI_KEY, WANAPI_SITE: "cn" });
    assert.ok(options.env.WANAPI_API_KEY === env.WANAPI_KEY);
    assert.equal(options.env.WANAPIS_BASE_URL, mainlandBase);
    assert.deepEqual(options.args, mcpServer.args);
  }
  assert.equal(serverOptions({ WANAPI_BASE_URL: customBase }).env.WANAPIS_BASE_URL, customBase);
  assert.equal(serverOptions({ WANAPIS_BASE_URL: customBase, WANAPI_SITE: "cn" }).env.WANAPIS_BASE_URL, customBase);
});

const mcpVideo = { model: "seedance-2.6-flash", seconds: 5, resolution: "720p" };
function mockMcp(quote, isError = false) {
  const calls = [];
  return {
    calls,
    async callTool({ name, arguments: args }) {
      calls.push(name);
      if (name === "wanapis_estimate_cost") assert.deepEqual(args, mcpVideo);
      else {
        assert.equal(name, "wanapis_generate_video");
        checkBody(args, mcpVideo);
      }
      const reply = name === "wanapis_estimate_cost" ? quote : { task_id: "task-42" };
      return { isError, content: [{ type: "text", text: JSON.stringify(reply) }] };
    },
  };
}

test("MCP estimates first and submits only for an exact interactive yes", async () => {
  for (const [dryRun, answer] of [[true, "yes"], [false, ""], [false, "no"], [false, "YES"], [false, "yes "], [false, "yes"]]) {
    const client = mockMcp({ estimate: 1.25, currency: "CNY" });
    const output = [];
    const confirm = async () => {
      assert.equal(dryRun, false);
      assert.match(output.join("\n"), /1\.25 CNY[\s\S]*USD/);
      return answer;
    };
    await estimateAndGenerate(client, { dryRun, confirm, log: line => output.push(line) });
    if (!dryRun && answer === "yes") {
      assert.deepEqual(client.calls, ["wanapis_estimate_cost", "wanapis_generate_video"]);
      assert.match(output.join("\n"), /task_id=task-42[\s\S]*wanapis_check_task.*billing/);
    } else {
      assert.deepEqual(client.calls, ["wanapis_estimate_cost"]);
      assert.equal(output.at(-1), "No task submitted.");
    }
  }
});

test("MCP stops before confirmation on missing prices, invalid currency and tool errors", async () => {
  for (const [estimate, currency, isError] of [
    [null, "CNY"], ["1", "CNY"], [-1, "USD"], [1, ""], [1, "USD", true],
  ]) {
    const client = mockMcp({ estimate, currency }, isError);
    await assert.rejects(estimateAndGenerate(client, { confirm: assert.fail, log: assert.fail }), /estimate/);
    assert.deepEqual(client.calls, ["wanapis_estimate_cost"]);
  }
});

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
  ["image/gpt-image-2", "/images/tasks", {
    model: "gpt-image-2.6-flare", quality: "low", resolution: "1k", size: "1:1", n: 1,
  }, "generate_async.py"],
  ["image/flux-3.1", "/images/tasks", {
    model: "flux-3.1-image", resolution: "1K", quality: "quality", aspect_ratio: "1:1", output_format: "png",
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
    example = runpy.run_path(sys.argv.pop(1))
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

    replies = iter([{"task_id": "task-1"}] + [{"status": "in_progress"}] * 180)
    calls.clear()
    try:
        example["main"]()
    except SystemExit as error:
        assert "timed out" in str(error) and len(calls) == 181
    else:
        raise AssertionError("Polling did not time out")
`;

// Intercept uploads, submissions and polling. No server or real API key is needed.
const shellMock = `
polls=0
sleep() { polls=$((polls + 1)); }
curl() {
  [[ "$*" != *"$WANAPI_KEY"* ]] || return 1
  if [[ "$*" == *" -K - "* ]]; then
    [[ "$(cat)" == 'header = "Authorization: Bearer '"$WANAPI_KEY"'"' ]] || return 1
  else
    [[ "$*" == *" -H @-"* && "$(cat)" == "Authorization: Bearer $WANAPI_KEY" ]] || return 1
  fi
  if [[ "$*" == *" -F "* ]]; then
    [[ "$*" == *" $UPLOAD_ENDPOINT -F model=seedance-2.6-flash -F media_type=image -F "* ]] || return 1
    [[ "\${!#}" == 'file=@"'"$LOCAL_IMAGE"'";type=image/png' ]] || return 1
    echo upload >> "$BODY_FILE.calls"
    echo "$UPLOAD_REPLY"
    return
  fi
  if [[ "$*" == *" -d "* ]]; then
    [[ "$*" == *" $ENDPOINT "* && "$*" == *"Content-Type: application/json"* ]] || return 1
    [[ "$*" != *"signed.invalid"* ]] || return 1
    echo submit >> "$BODY_FILE.calls"
    local body="\${!#}"
    if [[ "$body" == @/dev/fd/* ]]; then
      cat "\${body#@}" > "$BODY_FILE" || return 1
    else
      printf '%s' "$body" > "$BODY_FILE"
    fi
    if [[ -n \${SYNC_REPLY:-} ]]; then echo "$SYNC_REPLY"
    else echo '{"data":{"task_id":"task-1"}}'; fi
  else
    [[ "\${!#}" == "$ENDPOINT/task-1" ]] || return 1
    echo poll >> "$BODY_FILE.calls"
    if [[ $polls == 1 ]]; then echo '{"status":"pending","result_url":"too-early"}'
    else echo "$COMPLETED"; fi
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

for (const [dir, path, expected, script = "generate.py"] of examples) {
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
    const sites = [[globalBase, {}], [customBase, { WANAPI_BASE_URL: customBase + "/" }]];
    if (dir === "image/flux-3.1" || dir === "image/gpt-image-2") sites.push([mainlandBase, { WANAPI_SITE: "cn" }]);
    for (const [base, settings] of sites) {
      const lines = run("python3", ["-I", "-B", "-c", pythonMock, join(dir, script)], {
        input: JSON.stringify(cases),
        env: { ...env, ...settings },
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
    assert.equal(readFileSync(bodyFile + ".calls", "utf8"), "submit\npoll\npoll\n");
    assert.equal(output, result);
  });
}

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 13, 10]);
const syncBody = { model: "gpt-image-2", size: "1024x1024", n: 1 };
const signed = "https://signed.invalid/still.png?sig=abc&expires=123";
const animationBody = {
  model: "seedance-2.6-flash", duration: 5, resolution: "720p", aspect_ratio: "adaptive",
  generate_audio: true, reference_images: [signed],
};

// Exercise argparse and the real file I/O. Decode multipart with an independent MIME parser.
const mediaCliMock = String.raw`
import io, json, os, runpy, sys
from contextlib import redirect_stdout
from email.parser import BytesParser
from email.policy import default
from pathlib import Path
from unittest.mock import patch

calls = []
replies = iter(json.load(sys.stdin))
def respond(req, **kwargs):
    assert req.get_header("Authorization") == "Bearer " + os.environ["WANAPI_KEY"]
    calls.append([req.get_method(), req.full_url])
    if req.data is not None:
        content_type = req.get_header("Content-type")
        if req.full_url.endswith("/media"):
            raw = ("Content-Type: " + content_type + "\r\n\r\n").encode() + req.data
            form = BytesParser(policy=default).parsebytes(raw)
            assert form.get_content_type() == "multipart/form-data" and not form.defects
            parts = list(form.iter_parts())
            fields = {p.get_param("name", header="content-disposition"): p for p in parts}
            assert len(parts) == 3 and set(fields) == {"model", "media_type", "file"}
            assert all(p.get_content_disposition() == "form-data" for p in parts)
            assert fields["model"].get_content() == "seedance-2.6-flash"
            assert fields["media_type"].get_content() == "image"
            assert fields["file"].get_filename() and fields["file"].get_content_type() == "image/png"
            assert fields["file"].get_payload(decode=True) == Path(sys.argv[-1]).read_bytes()
        else:
            assert content_type == "application/json"
            calls[-1].append(json.loads(req.data))
    return io.BytesIO(json.dumps(next(replies)).encode())

sys.argv.pop(0)
out = io.StringIO()
with patch("urllib.request.urlopen", respond), patch("time.sleep"), redirect_stdout(out):
    try:
        runpy.run_path(sys.argv[0], run_name="__main__")
    except SystemExit as error:
        assert error.code
        out.write(str(error.code))
print(json.dumps([calls, out.getvalue().strip()]))
`;

function mediaCli(args, replies, settings = {}) {
  const { status, stdout, stderr } = runPrivate("python3", ["-I", "-B", "-c", mediaCliMock, ...args],
    settings, JSON.stringify(replies));
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
}

test("GPT Image 2 sync Python and cURL save exact bytes or print the URL", () => {
  const dir = "image/gpt-image-2";
  const path = "/images/generations";
  for (const useUrl of [false, true]) {
    const reply = { data: [useUrl ? { url: result } : { b64_json: png.toString("base64") }] };
    const output = join(temp, "generated image.png");
    const [calls, printed] = mediaCli([dir + "/generate_sync.py", "--output", output], [reply],
      { WANAPI_OUTPUT: join(temp, "unused.png"), WANAPI_SITE: useUrl ? "cn" : "global" });
    checkBody(calls[0].pop(), syncBody);
    assert.deepEqual(calls, [["POST", (useUrl ? mainlandBase : globalBase) + path]]);
    assert.equal(printed, useUrl ? result : output);
    if (!useUrl) {
      assert.deepEqual(readFileSync(output), png);
      rmSync(output);
    }
    assert.ok(!existsSync(output) && !existsSync(join(temp, "unused.png")));

    const bodyFile = join(temp, "sync-" + useUrl + ".json");
    const { status, stdout, stderr } = runPrivate("bash", ["-c", shellMock, dir + "/generate.sh", "--sync"], {
      WANAPI_OUTPUT: output, WANAPI_SITE: "cn", WANAPI_BASE_URL: useUrl ? "" : customBase + "/",
      ENDPOINT: (useUrl ? mainlandBase : customBase) + path,
      BODY_FILE: bodyFile, SYNC_REPLY: JSON.stringify(reply),
    });
    assert.equal(status, 0, stderr);
    assert.equal(stdout.trim(), useUrl ? result : output);
    checkBody(JSON.parse(readFileSync(bodyFile, "utf8")), syncBody);
    assert.equal(readFileSync(bodyFile + ".calls", "utf8"), "submit\n");
    if (!useUrl) {
      assert.deepEqual(readFileSync(output), png);
      rmSync(output);
    }
    assert.ok(!existsSync(output));
  }
});

test("FLUX --animate validates the upload before submitting exactly one Seedance video", () => {
  const dir = "image/flux-3.1";
  const local = join(temp, "local still,1.png");
  writeFileSync(local, png);
  const completed = { data: { status: "SUCCESS", data: { result: { videos: [{ url: [result + ".mp4"] }] } } } };
  for (const [index, upload] of [{ url: signed }, { data: { url: signed } }, { url: "" }].entries()) {
    const valid = index !== 2;
    const base = index === 1 ? mainlandBase : customBase;
    const settings = { WANAPI_SITE: "cn", WANAPI_BASE_URL: index === 1 ? "" : customBase + "/" };
    const endpoint = base + "/video/generations";
    const poll = ["GET", endpoint + "/task-1"];
    const [calls, printed] = mediaCli([dir + "/generate.py", "--animate", local], [
      upload, { data: { task_id: "task-1" } }, { status: "pending", result_url: "too-early" }, completed,
    ], settings);
    if (valid) checkBody(calls[1].pop(), animationBody);
    const expected = [["POST", base + "/media"]];
    if (valid) expected.push(["POST", endpoint], poll, poll);
    assert.deepEqual(calls, expected);
    assert.equal(printed, valid ? result + ".mp4" : "Upload returned no temporary URL");

    const bodyFile = join(temp, "video-" + index + ".json");
    const args = index === 1 ? [local] : ["--animate", local];
    const { status, stdout, stderr } = runPrivate("bash", ["-c", shellMock, dir + "/generate.sh", ...args], {
      ...settings, ENDPOINT: endpoint, LOCAL_IMAGE: local, BODY_FILE: bodyFile,
      UPLOAD_ENDPOINT: base + "/media", UPLOAD_REPLY: JSON.stringify(upload), COMPLETED: JSON.stringify(completed),
    });
    assert.equal(status, valid ? 0 : 1, stderr);
    assert.equal(stdout.trim(), valid ? result + ".mp4" : "");
    assert.doesNotMatch(stderr, /signed\.invalid/);
    assert.equal(readFileSync(bodyFile + ".calls", "utf8"), valid ? "upload\nsubmit\npoll\npoll\n" : "upload\n");
    if (valid) checkBody(JSON.parse(readFileSync(bodyFile, "utf8")), animationBody);
    else assert.match(stderr, /no temporary URL/);
  }
});

test("media scripts reject invalid arguments and unsafe cURL config values before any request", () => {
  const mock = 'curl() { echo "unexpected request" >&2; return 1; }\nsource "$0"';
  for (const [script, flag] of [["image/gpt-image-2/generate.sh", "--syn"], ["image/flux-3.1/generate.sh", "--animate"]]) {
    for (const [args, settings, message] of [
      [[flag], {}, /Usage:/],
      [[], { WANAPI_KEY: env.WANAPI_KEY + '\n"' }, /Invalid WANAPI_KEY/],
    ]) {
      const { status, stdout, stderr } = runPrivate("bash", ["-c", mock, script, ...args], settings);
      assert.equal(status, 1);
      assert.equal(stdout, "");
      assert.match(stderr, message);
      assert.doesNotMatch(stderr, /unexpected request/);
    }
  }
});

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
    const usesConfig = file === "image/flux-3.1/generate.sh" || file === "image/gpt-image-2/generate.sh";
    assert.match(commands, usesConfig ? /printf [^|]+\|\s*curl -q -fsS -K -/ : /printf [^|]+\|\s*curl -fsS -H @-/);
    for (const [, args] of commands.matchAll(/\bcurl\s+([^|\n]+)/g)) {
      assert.match(args, usesConfig ? /-K -/ : /-H @-/);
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
