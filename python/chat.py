"""Minimal WanAPI chat example (OpenAI-compatible).

Run:
    pip install -r requirements.txt
    export WANAPI_KEY=sk-...
    python chat.py
"""
import os

from openai import OpenAI

client = OpenAI(
    api_key=os.environ["WANAPI_KEY"],
    base_url="https://api.wanapis.com/v1",
)

resp = client.chat.completions.create(
    model="gpt-5.5",  # any id from https://wanapi.ai/model
    messages=[{"role": "user", "content": "Say hello in one short sentence."}],
)

print(resp.choices[0].message.content)
