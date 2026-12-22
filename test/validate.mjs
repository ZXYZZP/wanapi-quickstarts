import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  ...process.env, WANAPI_KEY: "offline-test", WANAPI_BASE_URL: "", WANAPI_MODEL: "",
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
import io, json, runpy, sys
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch

calls = []
def respond(req, **kwargs):
    calls.append([req.get_method(), req.full_url, req.get_header("Authorization")])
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
  [[ "$*" == *"Authorization: Bearer $WANAPI_KEY"* ]] || return 1
  if [[ "$*" == *" -d "* ]]; then
    [[ "$*" == *" $ENDPOINT "* && "$*" == *"Content-Type: application/json"* ]] || return 1
    printf '%s' "\${!#}" > "$BODY_FILE"
    echo '{"data":{"task_id":"task-1"}}'
  else
    [[ "$*" == *" $ENDPOINT/task-1 "* ]] || return 1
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
        const poll = ["GET", endpoint + "/task-1", "Bearer offline-test"];
        assert.deepEqual(calls, [["POST", endpoint, "Bearer offline-test"], poll, poll]);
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
