import uvicorn
from server import config

if __name__ == "__main__":
    print(f"角色导演台 v{config.VERSION} → http://{config.HOST}:{config.PORT}")
    if config.HOST not in ("127.0.0.1", "localhost", "::1") and not config.ACCESS_TOKEN:
        raise SystemExit("非本机监听需要设置 ACCESS_TOKEN")
    uvicorn.run("server.app:app", host=config.HOST, port=config.PORT, reload=False)
