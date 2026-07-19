// Minimal WanAPI chat example (OpenAI-compatible).
// Run:
//   npm install
//   export WANAPI_KEY=sk-...
//   node chat.mjs
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.WANAPI_KEY,
  baseURL: "https://api.wanapis.com/v1",
});

const resp = await client.chat.completions.create({
  model: "gpt-5.5", // any id from https://wanapi.ai/model
  messages: [{ role: "user", content: "Say hello in one short sentence." }],
});

console.log(resp.choices[0].message.content);
