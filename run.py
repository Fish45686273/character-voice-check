import uvicorn
from server import config

if __name__ == "__main__":
    print(f"角色语言体检台 v{config.VERSION} → http://{config.HOST}:{config.PORT}")
    if config.HOST == "0.0.0.0" and not config.ACCESS_TOKEN:
        print("警告：正在监听所有网卡但未设 ACCESS_TOKEN，同网络任何人都能访问。")
    uvicorn.run("server.app:app", host=config.HOST, port=config.PORT, reload=False)
