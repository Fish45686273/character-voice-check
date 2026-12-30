import os
from pathlib import Path
from dotenv import load_dotenv

VERSION = "2.0.0"
ROOT = Path(__file__).resolve().parent.parent
DEMO = os.getenv("VOICE_CHECK_DEMO") == "1"
if not DEMO:
    load_dotenv(ROOT / ".env")

DATA_DIR = ROOT / "data"
if not DEMO:
    DATA_DIR.mkdir(exist_ok=True)
DB_PATH = DATA_DIR / "rehearsal.db"
STATIC_DIR = ROOT / "src"

HOST = os.getenv("HOST", "127.0.0.1")
PORT = 8028 if DEMO else int(os.getenv("PORT", "8010"))

# 局域网/公网暴露时必须设口令，否则同网络任何人都能刷你的额度
ACCESS_TOKEN = "" if DEMO else os.getenv("ACCESS_TOKEN", "").strip()

MODEL_BASE_URL = "" if DEMO else os.getenv("MODEL_BASE_URL", "https://api.deepseek.com/v1").strip()
MODEL_API_KEY = "" if DEMO else os.getenv("MODEL_API_KEY", "").strip()
MODEL_NAME = "离线模拟" if DEMO else os.getenv("MODEL_NAME", "deepseek-chat").strip()
MODEL_TIMEOUT = 120 if DEMO else float(os.getenv("MODEL_TIMEOUT", "120"))



def model_config() -> dict:
    """绝不把密钥回传前端，只告诉它有没有配。"""
    return {
        "base_url": MODEL_BASE_URL,
        "model": MODEL_NAME,
        "has_key": bool(MODEL_API_KEY),
        "auth_required": bool(ACCESS_TOKEN),
    }


def set_model_config(base_url: str | None = None, model: str | None = None, api_key: str | None = None):
    global MODEL_BASE_URL, MODEL_NAME, MODEL_API_KEY
    if base_url is not None and base_url.strip():
        if base_url.strip().rstrip("/") != MODEL_BASE_URL.rstrip("/"):
            MODEL_API_KEY = ""  # 切换服务时不转发上一服务的凭证
        MODEL_BASE_URL = base_url.strip().rstrip("/")
    if model is not None and model.strip():
        MODEL_NAME = model.strip()
    if api_key is not None and api_key.strip():
        MODEL_API_KEY = api_key.strip()