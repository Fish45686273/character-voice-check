"""离线演示。仅在本机启用临时数据库，所有模型请求均由示例函数处理。"""
import asyncio
import tempfile
from pathlib import Path

import uvicorn
import os
os.environ["VOICE_CHECK_DEMO"] = "1"
from server import config, llm
from server.app import app


async def demo(chat):
    system = chat[0]["content"]
    actor = system.split("你扮演：", 1)[-1].splitlines()[0]
    line = {"陈九": "（按住刀鞘）这趟镖，我不接。",
            "赵铁头": "（一拍桌子）你倒是说个缘由啊！",
            "苏婉": "（收起账本，沉默）"}.get(actor, "（退后一步）")
    for char in line:
        await asyncio.sleep(.15)
        yield {"type": "delta", "text": char}
    yield {"type": "done", "reply": llm.parse_reply(line)}


async def offline():
    return {"ok": False, "message": "离线演示不连接外部模型"}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        config.DB_PATH = Path(tmp) / "demo.db"
        config.MODEL_API_KEY = ""
        config.MODEL_NAME = "离线演示"
        llm.stream_chat = demo
        llm.test_connection = offline
        print("离线模拟，退出即清除演示数据。")
        uvicorn.run(app, host="127.0.0.1", port=8028)
