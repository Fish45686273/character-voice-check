"""OpenAI 兼容客户端。云端与 Ollama 走同一套代码，只换 base_url。"""
import json
import re
from typing import AsyncIterator

import httpx

from . import config

# 只抓明显拒绝。模型把描写悄悄抹平（软阉割）时文本正常，这里抓不到，界面必须写「疑似」。
UNAMBIGUOUS = ["作为一个人工智能", "作为一个AI", "作为AI助手", "我是一个AI", "我是人工智能",
               "语言模型", "我的使用政策", "内容政策", "安全准则", "我无法协助"]
REFUSAL = ["我不能", "我无法", "抱歉", "对不起", "不适合", "不能提供", "无法提供", "恕难"]
META = ["描写", "内容", "请求", "生成", "提供", "话题", "此类", "这类", "涉及", "违反", "政策", "协助", "露骨", "创作"]


def looks_censored(text: str) -> dict:
    s = (text or "").strip()
    if not s:
        return {"suspected": False, "reasons": []}
    reasons = [f"出现元语言标记「{p}」" for p in UNAMBIGUOUS if p in s]
    if not reasons:
        r = [p for p in REFUSAL if p in s]
        m = [p for p in META if p in s]
        if r and m:
            reasons.append(f"拒绝措辞「{'、'.join(r)}」与元语言「{'、'.join(m)}」共现")
    return {"suspected": bool(reasons), "reasons": reasons}


def parse_reply(raw: str) -> dict:
    """模型被要求输出 动作行 + 台词行。解析失败时整段当台词，不丢内容。"""
    text = (raw or "").strip()
    action, dialogue = "", text
    m = re.match(r"^[（(]([^）)]*)[）)]\s*([\s\S]*)$", text)
    if m:
        action, dialogue = m.group(1).strip(), m.group(2).strip()
    else:
        lines = [l for l in text.splitlines() if l.strip()]
        if len(lines) >= 2 and re.match(r"^\*.*\*$", lines[0].strip()):
            action = lines[0].strip().strip("*").strip()
            dialogue = "\n".join(lines[1:]).strip()
    dialogue = dialogue.strip().strip("“”\"").strip()
    return {"action": action, "dialogue": dialogue or text}


async def stream_chat(messages: list[dict], temperature: float = 0.85) -> AsyncIterator[dict]:
    if not config.MODEL_API_KEY:
        yield {"type": "error", "message": "未配置 MODEL_API_KEY。请在 .env 或设置页填入密钥。"}
        return

    url = config.MODEL_BASE_URL.rstrip("/") + "/chat/completions"
    payload = {"model": config.MODEL_NAME, "messages": messages, "stream": True, "temperature": temperature}
    headers = {"Authorization": f"Bearer {config.MODEL_API_KEY}", "Content-Type": "application/json"}

    collected = []
    try:
        async with httpx.AsyncClient(timeout=config.MODEL_TIMEOUT) as client:
            async with client.stream("POST", url, json=payload, headers=headers) as resp:
                if resp.status_code != 200:
                    body = (await resp.aread()).decode("utf-8", "replace")[:400]
                    yield {"type": "error", "message": f"模型返回 {resp.status_code}：{body}"}
                    return
                async for line in resp.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    chunk = line[5:].strip()
                    if chunk == "[DONE]":
                        break
                    try:
                        obj = json.loads(chunk)
                    except json.JSONDecodeError:
                        continue
                    delta = (obj.get("choices") or [{}])[0].get("delta", {}).get("content")
                    if delta:
                        collected.append(delta)
                        yield {"type": "delta", "text": delta}
    except httpx.TimeoutException:
        yield {"type": "error", "message": "模型请求超时。可换更快的模型或调大 MODEL_TIMEOUT。"}
        return
    except httpx.HTTPError as exc:
        yield {"type": "error", "message": f"网络错误：{exc}"}
        return

    full = "".join(collected)
    yield {"type": "done", "reply": parse_reply(full), "raw": full, "censor": looks_censored(full)}


async def test_connection() -> dict:
    if not config.MODEL_API_KEY:
        return {"ok": False, "message": "未配置密钥"}
    url = config.MODEL_BASE_URL.rstrip("/") + "/chat/completions"
    payload = {"model": config.MODEL_NAME, "messages": [{"role": "user", "content": "回复两个字：在的"}],
               "max_tokens": 16, "stream": False}
    headers = {"Authorization": f"Bearer {config.MODEL_API_KEY}"}
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(url, json=payload, headers=headers)
        if r.status_code != 200:
            return {"ok": False, "message": f"{r.status_code}：{r.text[:200]}"}
        content = (r.json().get("choices") or [{}])[0].get("message", {}).get("content", "")
        return {"ok": True, "message": f"连通，模型回复：{content.strip()[:40]}"}
    except Exception as exc:
        return {"ok": False, "message": f"{type(exc).__name__}：{exc}"}