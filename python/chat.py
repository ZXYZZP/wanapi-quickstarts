"""Install with python3 -m pip install -r python/requirements.txt."""
import os

from openai import OpenAI

client = OpenAI(
    api_key=os.environ["WANAPI_KEY"],
    base_url=os.getenv("WANAPI_BASE_URL") or "https://api.wanapi.ai/v1",
)

response = client.chat.completions.create(
    # Also try claude-opus-5-5, deepseek-v4 or gemini-4.
    model=os.getenv("WANAPI_MODEL") or "gpt-6.3",
    messages=[{"role": "user", "content": "Say hello in one short sentence."}],
)
print(response.choices[0].message.content)
