import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

const video = { model: "seedance-2.6-flash", seconds: 5, resolution: "720p" };

export function serverOptions(env) {
  const site = env.WANAPI_SITE || "global";
  if (!["global", "cn"].includes(site)) throw Error("Choose WANAPI_SITE=global or cn.");
  const base = site === "cn" ? "https://api.wanapis.com/v1" : "https://api.wanapi.ai/v1";
  return {
    command: "npx",
    args: ["-y", "--package=@wanapis/mcp@0.3.0", "wanapis-mcp"],
    env: {
      WANAPIS_BASE_URL: env.WANAPIS_BASE_URL || env.WANAPI_BASE_URL || base,
      WANAPI_API_KEY: env.WANAPIS_API_KEY || env.WANAPI_API_KEY || env.WANAPI_KEY || "",
    },
  };
}

async function call(client, name, args) {
  const reply = await client.callTool({ name, arguments: args });
  if (reply.isError) throw Error(`${name} failed. Check the catalog and credentials for this site.`);
  const text = reply.content.find(item => item.type === "text")?.text;
  if (!text) throw Error(`${name} returned no result.`);
  return JSON.parse(text);
}

async function ask() {
  if (!process.stdin.isTTY) return "";
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    input.setPrompt("Type yes to submit one billable video task: ");
    input.prompt();
    for await (const answer of input) return answer;
    return "";  // EOF also declines the task.
  } finally {
    input.close();
  }
}

export async function estimateAndGenerate(client, { dryRun = false, confirm = ask, log = console.log } = {}) {
  const quote = await call(client, "wanapis_estimate_cost", video);
  if (!Number.isFinite(quote.estimate) || quote.estimate < 0 || !/^[A-Z]{3}$/.test(quote.currency)) {
    throw Error("No valid estimate and currency. No task submitted.");
  }
  log(`${video.model} (${video.seconds}s, ${video.resolution}) estimate: ${quote.estimate} ${quote.currency}`);
  log("Compare with live USD prices at https://wanapi.ai/compare/multimodal-api-pricing before spending.");
  if (dryRun || await confirm() !== "yes") {
    log("No task submitted.");
    return;
  }

  const task = await call(client, "wanapis_generate_video", {
    ...video, prompt: "A small sailboat crosses a quiet bay at sunrise.",
  });
  if (!task.task_id) throw Error("Missing task_id. Check existing tasks before retrying.");
  log(`task_id=${task.task_id}`);
  log('Use wanapis_check_task with this task_id and kind="video" for status and billing.');
}

async function main(args) {
  if (args.length && (args.length !== 1 || args[0] !== "--dry-run")) {
    throw Error("Usage: node estimate_and_generate.mjs [--dry-run]");
  }
  const options = serverOptions(process.env);
  const dryRun = args.includes("--dry-run") || !options.env.WANAPI_API_KEY;
  // Keep the offline tests independent of an SDK installation and npx.
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const client = new Client({ name: "wanapi-quickstart", version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport(options));
    await estimateAndGenerate(client, { dryRun });
  } finally {
    await client.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
