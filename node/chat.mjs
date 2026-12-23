// Install with npm install --prefix node from the repository root.
import OpenAI from "openai";

if (!process.env.WANAPI_KEY) throw new Error("Set WANAPI_KEY first");
const client = new OpenAI({
  apiKey: process.env.WANAPI_KEY,
  baseURL: process.env.WANAPI_BASE_URL || "https://api.wanapi.ai/v1",
});

const response = await client.chat.completions.create({
  // Also try claude-opus-5-5, deepseek-v4 or gemini-4.
  model: process.env.WANAPI_MODEL || "gpt-6.3",
  messages: [{ role: "user", content: "Say hello in one short sentence." }],
});
console.log(response.choices[0].message.content);
