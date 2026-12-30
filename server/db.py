import json
import sqlite3
import time
import uuid
from contextlib import contextmanager

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS world (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, summary TEXT DEFAULT '', ord INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS character (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, tint TEXT DEFAULT 'indigo',
  origin_world_id TEXT, identity TEXT DEFAULT '', personality TEXT DEFAULT '',
  speech_style TEXT DEFAULT '', card_json TEXT DEFAULT '{}', world_rules_json TEXT DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS world_entry (
  id TEXT PRIMARY KEY, world_id TEXT NOT NULL, keywords_json TEXT DEFAULT '[]',
  content TEXT DEFAULT '', always_on INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS scene (
  id TEXT PRIMARY KEY, world_id TEXT NOT NULL, title TEXT DEFAULT '',
  location TEXT DEFAULT '', time TEXT DEFAULT '', goal TEXT DEFAULT '',
  participants_json TEXT DEFAULT '[]', author_as TEXT
);
CREATE TABLE IF NOT EXISTS message (
  id TEXT PRIMARY KEY, scene_id TEXT NOT NULL, speaker TEXT NOT NULL,
  kind TEXT NOT NULL, content TEXT DEFAULT '', created_at INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_message_scene ON message(scene_id, created_at);
CREATE TABLE IF NOT EXISTS memory (
  id TEXT PRIMARY KEY, character_id TEXT NOT NULL, world_id TEXT NOT NULL,
  kind TEXT DEFAULT 'fact', subject TEXT DEFAULT '', content TEXT DEFAULT '',
  visibility TEXT DEFAULT 'public', source_scene_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_memory_scope ON memory(character_id, world_id);
CREATE TABLE IF NOT EXISTS pending (
  id TEXT PRIMARY KEY, world_id TEXT NOT NULL, character_id TEXT NOT NULL,
  kind TEXT DEFAULT 'fact', subject TEXT DEFAULT '', content TEXT DEFAULT '',
  visibility TEXT DEFAULT 'public', source_message_id TEXT
);
CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT);
"""


@contextmanager
def conn():
    c = sqlite3.connect(config.DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    try:
        yield c
        c.commit()
    finally:
        c.close()


def uid(prefix: str) -> str:
    return prefix + uuid.uuid4().hex[:9]


def now_ms() -> int:
    return int(time.time() * 1000)


def init_db():
    with conn() as c:
        c.executescript(SCHEMA)
        # 旧记录没有在场名单，保留给作者查看，但不猜测谁听过。
        for table, column, default in (("message", "witnesses", "[]"),
                                       ("scene", "direction", "{}")):
            if column not in {r["name"] for r in c.execute(f"PRAGMA table_info({table})")}:
                c.execute(f"ALTER TABLE {table} ADD COLUMN {column} TEXT NOT NULL DEFAULT '{default}'")
        seeded = c.execute("SELECT value FROM app_state WHERE key='seeded'").fetchone()
        if not seeded:
            _seed(c)
            c.execute("INSERT OR REPLACE INTO app_state(key,value) VALUES('seeded','1')")


def reset_db():
    with conn() as c:
        for t in ("world", "character", "world_entry", "scene", "message", "memory", "pending", "app_state"):
            c.execute(f"DELETE FROM {t}")
        _seed(c)
        c.execute("INSERT OR REPLACE INTO app_state(key,value) VALUES('seeded','1')")


def get_state(c, key, default=None):
    row = c.execute("SELECT value FROM app_state WHERE key=?", (key,)).fetchone()
    return json.loads(row["value"]) if row else default


def set_state(c, key, value):
    c.execute("INSERT OR REPLACE INTO app_state(key,value) VALUES(?,?)", (key, json.dumps(value, ensure_ascii=False)))


def _seed(c):
    # 种子由前端 src/data/seed.js 导出，两边同一份，避免手抄漂移
    data = json.loads((config.ROOT / "server" / "seed.json").read_text(encoding="utf-8"))
    WORLDS = data["worlds"]
    CHARACTERS = data["characters"]
    WORLD_ENTRIES = data["worldEntries"]
    SCENES = data["scenes"]
    MESSAGES = data["messages"]
    MEMORY = data["memory"]
    PENDING = data["pending"]
    CURRENT = data["current"]

    for i, w in enumerate(WORLDS):
        c.execute("INSERT INTO world(id,name,summary,ord) VALUES(?,?,?,?)", (w["id"], w["name"], w.get("summary", ""), i))
    for ch in CHARACTERS:
        c.execute(
            "INSERT INTO character(id,name,tint,origin_world_id,identity,personality,speech_style,card_json,world_rules_json)"
            " VALUES(?,?,?,?,?,?,?,?,?)",
            (ch["id"], ch["name"], ch.get("tint", "indigo"), ch.get("originWorldId"),
             ch.get("identity", ""), ch.get("personality", ""), ch.get("speech_style", ""),
             json.dumps(ch.get("card", {}), ensure_ascii=False),
             json.dumps(ch.get("worldRules", {}), ensure_ascii=False)),
        )
    for e in WORLD_ENTRIES:
        c.execute("INSERT INTO world_entry(id,world_id,keywords_json,content,always_on) VALUES(?,?,?,?,?)",
                  (e["id"], e["worldId"], json.dumps(e.get("keywords", []), ensure_ascii=False),
                   e.get("content", ""), int(e.get("alwaysOn", False))))
    for s in SCENES:
        c.execute("INSERT INTO scene(id,world_id,title,location,time,goal,participants_json,author_as)"
                  " VALUES(?,?,?,?,?,?,?,?)",
                  (s["id"], s["worldId"], s.get("title", ""), s.get("location", ""), s.get("time", ""),
                   s.get("goal", ""), json.dumps(s.get("participants", []), ensure_ascii=False), s.get("authorAs")))
    base = now_ms()
    for i, m in enumerate(MESSAGES):
        c.execute("INSERT INTO message(id,scene_id,speaker,kind,content,created_at) VALUES(?,?,?,?,?,?)",
                  (m["id"], m["sceneId"], m["speaker"], m["kind"], m["content"], base + i))
    c.execute("UPDATE message SET witnesses=(SELECT participants_json FROM scene WHERE scene.id=message.scene_id)")
    for m in MEMORY:
        c.execute("INSERT INTO memory(id,character_id,world_id,kind,subject,content,visibility,source_scene_id)"
                  " VALUES(?,?,?,?,?,?,?,?)",
                  (m["id"], m["characterId"], m["worldId"], m.get("kind", "fact"), m.get("subject", ""),
                   m.get("content", ""), m.get("visibility", "public"), m.get("sourceSceneId")))
    for p in PENDING:
        c.execute("INSERT INTO pending(id,world_id,character_id,kind,subject,content,visibility,source_message_id)"
                  " VALUES(?,?,?,?,?,?,?,?)",
                  (p["id"], p["worldId"], p["characterId"], p.get("kind", "fact"), p.get("subject", ""),
                   p.get("content", ""), p.get("visibility", "public"), p.get("sourceMessageId")))
    set_state(c, "current_world_id", CURRENT["world"])
    set_state(c, "current_scene_by_world", CURRENT["scenes"])