import json
from typing import Any

from fastapi import FastAPI, Request, HTTPException, Body
from fastapi.responses import JSONResponse, StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, db, llm, prompt, story, project

app = FastAPI(title="角色导演台", version=config.VERSION)


@app.on_event("startup")
def _startup():
    db.init_db()


@app.middleware("http")
async def guard(request: Request, call_next):
    origin = request.headers.get("origin")
    host = request.headers.get("host", "")
    if request.url.path.startswith("/api/"):
        if request.url.hostname not in {"127.0.0.1", "localhost", "::1", "testserver"} and not config.ACCESS_TOKEN:
            return JSONResponse({"detail": "非本机访问需要配置访问口令"}, status_code=403)
        if origin and origin != f"{request.url.scheme}://{host}":
            return JSONResponse({"detail": "不接受跨站请求"}, status_code=403)
    # 静态页不含数据；数据与模型调用全在 /api 后面，口令只守这里
    if config.ACCESS_TOKEN and request.url.path.startswith("/api/") and request.url.path != "/api/health":
        if request.headers.get("x-access-token", "") != config.ACCESS_TOKEN:
            return JSONResponse({"detail": "访问口令不正确"}, status_code=401)
    # 平行线只可写入自己的事件。世界书、旧稿、手工记忆均属于共享基底。
    if request.method in {"POST", "PUT", "DELETE", "PATCH"} and request.url.path.startswith("/api/"):
        if request.url.path.rstrip("/") not in {"/api/story", "/api/restore-projects", "/api/generate", "/api/current-world",
                                                "/api/current-scene", "/api/model-config", "/api/model-test"}:
            with db.conn() as c:
                wid = db.get_state(c, "current_world_id")
                if wid and story.read(c, wid)["alt"] is not None:
                    return JSONResponse({"detail": "请先退出平行线再修改共用资料"}, status_code=409)
    return await call_next(request)


def rows(c, sql, args=()):
    return [dict(r) for r in c.execute(sql, args).fetchall()]


def char_out(r: dict) -> dict:
    return {
        "id": r["id"], "name": r["name"], "tint": r["tint"], "originWorldId": r["origin_world_id"],
        "identity": r["identity"], "personality": r["personality"], "speech_style": r["speech_style"],
        "card": json.loads(r["card_json"] or "{}"), "worldRules": json.loads(r["world_rules_json"] or "{}"),
    }


def scene_out(r: dict) -> dict:
    return {
        "id": r["id"], "worldId": r["world_id"], "title": r["title"], "location": r["location"],
        "time": r["time"], "goal": r["goal"], "participants": json.loads(r["participants_json"] or "[]"),
        "authorAs": r["author_as"], **json.loads(r["direction"]),
    }


def entry_out(r: dict) -> dict:
    return {"id": r["id"], "worldId": r["world_id"], "keywords": json.loads(r["keywords_json"] or "[]"),
            "content": r["content"], "alwaysOn": bool(r["always_on"])}


def active_scene(c):
    wid = db.get_state(c, "current_world_id")
    mapping = db.get_state(c, "current_scene_by_world", {})
    sid = mapping.get(wid)
    r = c.execute("SELECT * FROM scene WHERE id=? AND world_id=?", (sid, wid)).fetchone()
    if not r:
        r = c.execute("SELECT * FROM scene WHERE world_id=? LIMIT 1", (wid,)).fetchone()
    return dict(r) if r else None


@app.get("/api/health")
def health():
    return {"ok": True, "version": app.version, "auth_required": bool(config.ACCESS_TOKEN), "demo": config.DEMO}


# ── 世界观 ──
@app.get("/api/worlds")
def list_worlds():
    with db.conn() as c:
        return rows(c, "SELECT id,name,summary FROM world ORDER BY ord")


@app.get("/api/current-world")
def current_world():
    with db.conn() as c:
        return db.get_state(c, "current_world_id")


@app.put("/api/current-world")
def set_current_world(payload: dict = Body(...)):
    wid = payload.get("id")
    with db.conn() as c:
        if not c.execute("SELECT 1 FROM world WHERE id=?", (wid,)).fetchone():
            raise HTTPException(404, "世界观不存在")
        db.set_state(c, "current_world_id", wid)
        mapping = db.get_state(c, "current_scene_by_world", {})
        if not mapping.get(wid):
            r = c.execute("SELECT id FROM scene WHERE world_id=? LIMIT 1", (wid,)).fetchone()
            if r:
                mapping[wid] = r["id"]
                db.set_state(c, "current_scene_by_world", mapping)
    return wid


@app.post("/api/worlds")
def save_world(payload: dict = Body(...)):
    with db.conn() as c:
        wid = payload.get("id")
        if wid and c.execute("SELECT 1 FROM world WHERE id=?", (wid,)).fetchone():
            c.execute("UPDATE world SET name=COALESCE(?,name), summary=COALESCE(?,summary) WHERE id=?",
                      (payload.get("name"), payload.get("summary"), wid))
            record = dict(c.execute("SELECT id,name,summary FROM world WHERE id=?", (wid,)).fetchone())
        else:
            wid = wid or db.uid("wd")
            n = c.execute("SELECT COUNT(*) n FROM world").fetchone()["n"]
            record = {"id": wid, "name": payload.get("name", "新世界"), "summary": payload.get("summary", "")}
            c.execute("INSERT INTO world(id,name,summary,ord) VALUES(?,?,?,?)",
                      (record["id"], record["name"], record["summary"], n))
            sid = db.uid("s")
            c.execute("INSERT INTO scene(id,world_id,title,participants_json) VALUES(?,?,?,?)",
                      (sid, wid, "未命名场景", "[]"))
            mapping = db.get_state(c, "current_scene_by_world", {})
            mapping[wid] = sid
            db.set_state(c, "current_scene_by_world", mapping)
    return record


@app.delete("/api/worlds/{wid}")
def delete_world(wid: str):
    with db.conn() as c:
        if c.execute("SELECT COUNT(*) n FROM world").fetchone()["n"] <= 1:
            raise HTTPException(400, "至少保留一个世界观")
        c.execute("DELETE FROM app_state WHERE key=?", ("story:"+wid,))
        sids = [r["id"] for r in c.execute("SELECT id FROM scene WHERE world_id=?", (wid,))]
        for sid in sids:
            c.execute("DELETE FROM message WHERE scene_id=?", (sid,))
        c.execute("DELETE FROM scene WHERE world_id=?", (wid,))
        c.execute("DELETE FROM world_entry WHERE world_id=?", (wid,))
        c.execute("DELETE FROM memory WHERE world_id=?", (wid,))
        c.execute("DELETE FROM pending WHERE world_id=?", (wid,))
        c.execute("DELETE FROM world WHERE id=?", (wid,))
        for r in c.execute("SELECT id,origin_world_id,world_rules_json FROM character").fetchall():
            rules = json.loads(r["world_rules_json"] or "{}")
            rules.pop(wid, None)
            origin = None if r["origin_world_id"] == wid else r["origin_world_id"]
            c.execute("UPDATE character SET origin_world_id=?, world_rules_json=? WHERE id=?",
                      (origin, json.dumps(rules, ensure_ascii=False), r["id"]))
        mapping = db.get_state(c, "current_scene_by_world", {})
        mapping.pop(wid, None)
        db.set_state(c, "current_scene_by_world", mapping)
        if db.get_state(c, "current_world_id") == wid:
            first = c.execute("SELECT id FROM world ORDER BY ord LIMIT 1").fetchone()
            db.set_state(c, "current_world_id", first["id"])
    return wid


# ── 角色卡 ──
@app.get("/api/characters")
def list_characters():
    with db.conn() as c:
        return [char_out(r) for r in c.execute("SELECT * FROM character").fetchall()]


@app.post("/api/characters")
def save_character(payload: dict = Body(...)):
    cid = payload.get("id") or db.uid("c")
    with db.conn() as c:
        exists = c.execute("SELECT 1 FROM character WHERE id=?", (cid,)).fetchone()
        args = (payload.get("name", "").strip(), payload.get("tint", "indigo"), payload.get("originWorldId"),
                payload.get("identity", ""), payload.get("personality", ""), payload.get("speech_style", ""),
                json.dumps(payload.get("card", {}), ensure_ascii=False),
                json.dumps(payload.get("worldRules", {}), ensure_ascii=False))
        if exists:
            c.execute("UPDATE character SET name=?,tint=?,origin_world_id=?,identity=?,personality=?,"
                      "speech_style=?,card_json=?,world_rules_json=? WHERE id=?", (*args, cid))
        else:
            if not args[0]:
                raise HTTPException(400, "姓名不能为空")
            c.execute("INSERT INTO character(id,name,tint,origin_world_id,identity,personality,speech_style,"
                      "card_json,world_rules_json) VALUES(?,?,?,?,?,?,?,?,?)", (cid, *args))
        return char_out(dict(c.execute("SELECT * FROM character WHERE id=?", (cid,)).fetchone()))


@app.delete("/api/characters/{cid}")
def delete_character(cid: str):
    with db.conn() as c:
        row = c.execute("SELECT * FROM character WHERE id=?", (cid,)).fetchone()
        removed = char_out(dict(row)) if row else None
        c.execute("DELETE FROM character WHERE id=?", (cid,))
        c.execute("DELETE FROM memory WHERE character_id=?", (cid,))
        c.execute("DELETE FROM pending WHERE character_id=?", (cid,))
        for s in c.execute("SELECT id,participants_json FROM scene").fetchall():
            parts = [p for p in json.loads(s["participants_json"] or "[]") if p != cid]
            c.execute("UPDATE scene SET participants_json=? WHERE id=?", (json.dumps(parts), s["id"]))
    return removed


# ── 记忆 ──
@app.get("/api/memory")
def list_memory(character_id: str | None = None, world_id: str | None = None):
    with db.conn() as c:
        out = rows(c, "SELECT * FROM memory")
    out = [{"id": m["id"], "characterId": m["character_id"], "worldId": m["world_id"], "kind": m["kind"],
            "subject": m["subject"], "content": m["content"], "visibility": m["visibility"],
            "sourceSceneId": m["source_scene_id"]} for m in out]
    if character_id:
        out = [m for m in out if m["characterId"] == character_id]
    if world_id:
        out = [m for m in out if m["worldId"] == world_id]
    return out


@app.post("/api/memory")
def save_memory(payload: dict = Body(...)):
    mid = payload.get("id") or db.uid("mem")
    with db.conn() as c:
        wid = payload.get("worldId") or db.get_state(c, "current_world_id")
        args = (payload.get("characterId"), wid, payload.get("kind", "fact"), payload.get("subject", ""),
                payload.get("content", ""), payload.get("visibility", "public"), payload.get("sourceSceneId"))
        if c.execute("SELECT 1 FROM memory WHERE id=?", (mid,)).fetchone():
            c.execute("UPDATE memory SET character_id=?,world_id=?,kind=?,subject=?,content=?,visibility=?,"
                      "source_scene_id=? WHERE id=?", (*args, mid))
        else:
            c.execute("INSERT INTO memory(id,character_id,world_id,kind,subject,content,visibility,source_scene_id)"
                      " VALUES(?,?,?,?,?,?,?,?)", (mid, *args))
    return {"id": mid, "characterId": args[0], "worldId": args[1], "kind": args[2], "subject": args[3],
            "content": args[4], "visibility": args[5], "sourceSceneId": args[6]}


@app.delete("/api/memory/{mid}")
def delete_memory(mid: str):
    with db.conn() as c:
        r = c.execute("SELECT * FROM memory WHERE id=?", (mid,)).fetchone()
        c.execute("DELETE FROM memory WHERE id=?", (mid,))
    if not r:
        return None
    return {"id": r["id"], "characterId": r["character_id"], "worldId": r["world_id"], "kind": r["kind"],
            "subject": r["subject"], "content": r["content"], "visibility": r["visibility"],
            "sourceSceneId": r["source_scene_id"]}


# ── 世界书 ──
@app.get("/api/world-entries")
def list_entries(world_id: str | None = None):
    with db.conn() as c:
        rs = rows(c, "SELECT * FROM world_entry WHERE ? IS NULL OR world_id=?", (world_id, world_id))
    return [entry_out(r) for r in rs]


@app.post("/api/world-entries")
def save_entry(payload: dict = Body(...)):
    eid = payload.get("id") or db.uid("w")
    with db.conn() as c:
        wid = payload.get("worldId") or db.get_state(c, "current_world_id")
        args = (wid, json.dumps(payload.get("keywords", []), ensure_ascii=False),
                payload.get("content", ""), int(bool(payload.get("alwaysOn"))))
        if c.execute("SELECT 1 FROM world_entry WHERE id=?", (eid,)).fetchone():
            c.execute("UPDATE world_entry SET world_id=?,keywords_json=?,content=?,always_on=? WHERE id=?", (*args, eid))
        else:
            c.execute("INSERT INTO world_entry(id,world_id,keywords_json,content,always_on) VALUES(?,?,?,?,?)", (eid, *args))
    return {"id": eid, "worldId": wid, "keywords": payload.get("keywords", []),
            "content": payload.get("content", ""), "alwaysOn": bool(payload.get("alwaysOn"))}


@app.delete("/api/world-entries/{eid}")
def delete_entry(eid: str):
    with db.conn() as c:
        r = c.execute("SELECT * FROM world_entry WHERE id=?", (eid,)).fetchone()
        c.execute("DELETE FROM world_entry WHERE id=?", (eid,))
    return entry_out(dict(r)) if r else None


# ── 场景 ──
@app.get("/api/scene")
def get_scene():
    with db.conn() as c:
        s = active_scene(c)
    return scene_out(s) if s else None


@app.get("/api/scenes")
def list_scenes(world_id: str | None = None):
    with db.conn() as c:
        rs = rows(c, "SELECT * FROM scene WHERE ? IS NULL OR world_id=?", (world_id, world_id))
    return [scene_out(r) for r in rs]


@app.put("/api/scene")
def save_scene(payload: dict = Body(...)):
    with db.conn() as c:
        cur = active_scene(c)
        if not cur:
            raise HTTPException(404, "没有可编辑的场景")
        parts = payload.get("participants", json.loads(cur["participants_json"] or "[]"))
        if payload.get("id", cur["id"]) != cur["id"]:
            raise HTTPException(409, "场景已切换")
        if not isinstance(parts, list) or not all(isinstance(i, str) for i in parts) or len(set(parts)) != len(parts):
            raise HTTPException(400, "在场名单无效")
        direction = json.loads(cur["direction"])
        goals = payload.get("goals", direction.get("goals", {}))
        boundary = payload.get("boundary", direction.get("boundary", ""))
        if not isinstance(goals, dict) or not isinstance(boundary, str) or not all(isinstance(g, str) for g in goals.values()):
            raise HTTPException(400, "场景边界或目标无效")
        direction = {"boundary": boundary, "goals": {i: goals[i] for i in parts if i in goals}}
        if len(parts) > 10:
            raise HTTPException(400, "一场最多 10 人")
        c.execute("UPDATE scene SET title=?,location=?,time=?,goal=?,participants_json=?,author_as=?,direction=? WHERE id=?",
                  (payload.get("title", cur["title"]), payload.get("location", cur["location"]),
                   payload.get("time", cur["time"]), payload.get("goal", cur["goal"]),
                   json.dumps(parts), payload.get("authorAs", cur["author_as"]), json.dumps(direction), cur["id"]))
        return scene_out(dict(c.execute("SELECT * FROM scene WHERE id=?", (cur["id"],)).fetchone()))


@app.post("/api/scenes")
def create_scene(payload: dict = Body(...)):
    sid = db.uid("s")
    with db.conn() as c:
        wid = payload.get("worldId") or db.get_state(c, "current_world_id")
        c.execute("INSERT INTO scene(id,world_id,title,participants_json) VALUES(?,?,?,?)",
                  (sid, wid, payload.get("title", "新场景"), "[]"))
        mapping = db.get_state(c, "current_scene_by_world", {})
        mapping[wid] = sid
        db.set_state(c, "current_scene_by_world", mapping)
        return scene_out(dict(c.execute("SELECT * FROM scene WHERE id=?", (sid,)).fetchone()))


@app.put("/api/current-scene")
def set_current_scene(payload: dict = Body(...)):
    sid = payload.get("id")
    with db.conn() as c:
        r = c.execute("SELECT * FROM scene WHERE id=?", (sid,)).fetchone()
        if not r:
            raise HTTPException(404, "场景不存在")
        mapping = db.get_state(c, "current_scene_by_world", {})
        mapping[r["world_id"]] = sid
        db.set_state(c, "current_scene_by_world", mapping)
        db.set_state(c, "current_world_id", r["world_id"])
        return scene_out(dict(r))


# ── 消息 ──
@app.get("/api/messages")
def list_messages(scene_id: str | None = None):
    with db.conn() as c:
        rs = rows(c, "SELECT * FROM message WHERE ? IS NULL OR scene_id=? ORDER BY created_at", (scene_id, scene_id))
    return [{"id": r["id"], "sceneId": r["scene_id"], "speaker": r["speaker"], "kind": r["kind"],
             "content": r["content"], "createdAt": r["created_at"], "witnesses": json.loads(r["witnesses"])} for r in rs]


@app.post("/api/messages")
def add_messages(payload: list[dict] = Body(...)):
    out = []
    with db.conn() as c:
        c.execute("BEGIN IMMEDIATE")
        s = active_scene(c)
        if not s:
            raise HTTPException(409, "场景已切换")
        base = max(db.now_ms(), c.execute("SELECT COALESCE(MAX(created_at),0)+1 FROM message WHERE scene_id=?", (s["id"],)).fetchone()[0])
        for i, m in enumerate(payload):
            mid = m.get("id") or db.uid("m")
            sid = m.get("sceneId") or (s["id"] if s else None)
            if sid != s["id"] or m.get("participants", json.loads(s["participants_json"])) != json.loads(s["participants_json"]):
                raise HTTPException(409, "场景或在场名单已变化，请刷新")
            if c.execute("SELECT 1 FROM message WHERE id=?", (mid,)).fetchone():
                raise HTTPException(409, "消息已存在")
            c.execute("INSERT INTO message(id,scene_id,speaker,kind,content,created_at,witnesses) VALUES(?,?,?,?,?,?,?)",
                      (mid, sid, m.get("speaker", ""), m.get("kind", "dialogue"), m.get("content", ""), base + i, s["participants_json"]))
            out.append({"id": mid, "sceneId": sid, "speaker": m.get("speaker", ""), "kind": m.get("kind", "dialogue"),
                        "content": m.get("content", ""), "createdAt": base + i})
    return out


@app.patch("/api/messages/{mid}")
def update_message(mid: str, payload: dict = Body(...)):
    with db.conn() as c:
        r = c.execute("SELECT * FROM message WHERE id=?", (mid,)).fetchone()
        if not r:
            raise HTTPException(404, "消息不存在")
        if payload.get("sceneId") and (payload["sceneId"] != r["scene_id"] or active_scene(c)["id"] != r["scene_id"]):
            raise HTTPException(409, "场景已变化")
        c.execute("UPDATE message SET content=?, kind=? WHERE id=?",
                  (payload.get("content", r["content"]), payload.get("kind", r["kind"]), mid))
        r = c.execute("SELECT * FROM message WHERE id=?", (mid,)).fetchone()
    return {"id": r["id"], "sceneId": r["scene_id"], "speaker": r["speaker"], "kind": r["kind"],
            "content": r["content"], "createdAt": r["created_at"]}


@app.delete("/api/messages/{mid}")
def delete_message(mid: str):
    with db.conn() as c:
        r = c.execute("SELECT * FROM message WHERE id=?", (mid,)).fetchone()
        removed = {"id": r["id"], "sceneId": r["scene_id"], "speaker": r["speaker"], "kind": r["kind"],
                   "content": r["content"], "createdAt": r["created_at"], "witnesses": json.loads(r["witnesses"])} if r else None
        orphaned = rows(c, "SELECT * FROM pending WHERE source_message_id=?", (mid,))
        c.execute("DELETE FROM message WHERE id=?", (mid,))
        c.execute("DELETE FROM pending WHERE source_message_id=?", (mid,))
    return {"removed": removed, "orphaned": [
        {"id": p["id"], "worldId": p["world_id"], "characterId": p["character_id"], "kind": p["kind"],
         "subject": p["subject"], "content": p["content"], "visibility": p["visibility"],
         "sourceMessageId": p["source_message_id"]} for p in orphaned]}


@app.post("/api/messages/restore")
def restore_message(payload: dict = Body(...)):
    with db.conn() as c:
        r = payload.get("removed")
        if r:
            c.execute("INSERT OR IGNORE INTO message(id,scene_id,speaker,kind,content,created_at,witnesses) VALUES(?,?,?,?,?,?,?)",
                      (r["id"], r["sceneId"], r["speaker"], r["kind"], r["content"], r.get("createdAt", db.now_ms()), json.dumps(r.get("witnesses", []))))
        for p in payload.get("orphaned") or []:
            c.execute("INSERT OR REPLACE INTO pending(id,world_id,character_id,kind,subject,content,visibility,"
                      "source_message_id) VALUES(?,?,?,?,?,?,?,?)",
                      (p["id"], p["worldId"], p["characterId"], p["kind"], p["subject"], p["content"],
                       p["visibility"], p.get("sourceMessageId")))
    return r


# ── 待确认认知 ──
@app.get("/api/pending")
def list_pending(world_id: str | None = None):
    with db.conn() as c:
        rs = rows(c, "SELECT * FROM pending WHERE ? IS NULL OR world_id=?", (world_id, world_id))
    return [{"id": p["id"], "worldId": p["world_id"], "characterId": p["character_id"], "kind": p["kind"],
             "subject": p["subject"], "content": p["content"], "visibility": p["visibility"],
             "sourceMessageId": p["source_message_id"]} for p in rs]


@app.post("/api/pending/confirm")
def confirm_pending(payload: dict = Body(...)):
    ids = payload.get("ids") or []
    written = []
    with db.conn() as c:
        s = active_scene(c)
        for pid in ids:
            p = c.execute("SELECT * FROM pending WHERE id=?", (pid,)).fetchone()
            if not p:
                continue
            mid = db.uid("mem")
            c.execute("INSERT INTO memory(id,character_id,world_id,kind,subject,content,visibility,source_scene_id)"
                      " VALUES(?,?,?,?,?,?,?,?)",
                      (mid, p["character_id"], p["world_id"], p["kind"], p["subject"], p["content"],
                       p["visibility"], s["id"] if s else None))
            c.execute("DELETE FROM pending WHERE id=?", (pid,))
            written.append({"id": mid, "characterId": p["character_id"], "worldId": p["world_id"]})
    return written


@app.post("/api/reset")
def reset():
    db.reset_db()
    return {"ok": True}


# ── 模型 ──
@app.get("/api/model-config")
def get_model_config():
    return config.model_config()


@app.put("/api/model-config")
def put_model_config(payload: dict = Body(...)):
    if config.DEMO:
        raise HTTPException(403, "离线演示不保存模型设置")
    config.set_model_config(payload.get("base_url"), payload.get("model"), payload.get("api_key"))
    return config.model_config()


@app.post("/api/model-test")
async def model_test():
    return await llm.test_connection()


@app.post("/api/restore-projects")
def restore_projects(payload: list[dict] = Body(...)):
    story.require(1 <= len(payload) <= 10 and len(json.dumps(payload,ensure_ascii=False).encode()) <= 20000000,
                  "最多十个世界，总计不超过 20 MB")
    with db.conn() as c:
        c.execute("BEGIN IMMEDIATE")
        return [project.restore(c, raw) for raw in payload]


@app.get("/api/story")
def story_state(world_id: str):
    with db.conn() as c:
        return story.view(story.read(c, world_id))


@app.post("/api/story")
def story_change(payload: dict = Body(...)):
    with db.conn() as c:
        c.execute("BEGIN IMMEDIATE")
        return story.apply(c, scene_out(active_scene(c)), payload)


@app.post("/api/generate")
async def generate(payload: dict = Body(...)):
    speaker_id = payload.get("speakerId")
    instruction = payload.get("instruction")
    with db.conn() as c:
        c.execute("BEGIN")
        s = active_scene(c)
        if not s:
            raise HTTPException(400, "没有活动场景")
        wid = db.get_state(c, "current_world_id")
        world = dict(c.execute("SELECT * FROM world WHERE id=?", (wid,)).fetchone())
        sp = c.execute("SELECT * FROM character WHERE id=?", (speaker_id,)).fetchone()
        if not sp:
            raise HTTPException(404, "角色不存在")
        speaker = char_out(dict(sp))
        parts = json.loads(s["participants_json"] or "[]")
        if payload.get("sceneId", s["id"]) != s["id"] or payload.get("participants", parts) != parts:
            raise HTTPException(409, "场景已变化，请刷新")
        if speaker_id not in parts:
            raise HTTPException(403, "只能点名在场角色")
        participants = [char_out(dict(r)) for r in
                        c.execute(f"SELECT * FROM character WHERE id IN ({','.join('?' * len(parts))})", parts).fetchall()] if parts else []
        entries = [entry_out(r) for r in c.execute("SELECT * FROM world_entry WHERE world_id=?", (wid,))]
        book = story.read(c, wid)
        if book['revision'] or 'revision' in payload:
            story.check(book, scene_out(s), payload)
        msgs = []
        before = payload.get("before")
        for r in c.execute("SELECT * FROM message WHERE scene_id=? ORDER BY created_at,rowid", (s["id"],)):
            if before and r["id"] == before:
                if r["speaker"] != speaker["name"] or speaker_id not in json.loads(r["witnesses"]):
                    raise HTTPException(409, "不能代写他人或未知见闻")
                break
            if speaker_id in json.loads(r["witnesses"]) and r["kind"] in ("action", "dialogue", "narration"):
                msgs.append(dict(r))
        else:
            if before:
                raise HTTPException(409, "原句已变化")
        mem = [{"characterId": r["character_id"], "kind": r["kind"], "subject": r["subject"],
                "content": r["content"], "visibility": r["visibility"]}
               for r in c.execute("SELECT * FROM memory WHERE world_id=?", (wid,))]
        if not before:
            turns, notes = story.context(c, book, s['id'], speaker_id)
            msgs.extend(turns)
            mem.extend(dict(characterId=speaker_id, kind='experience', subject='',
                            visibility='public', content=note) for note in notes)
        else:
            story.require(book['alt'] is None, '平行线不能修改共用旧稿')
        author = c.execute("SELECT name FROM character WHERE id=?", (s["author_as"],)).fetchone()

    chat = prompt.build_messages(
        speaker=speaker, world=world, scene=scene_out(s), participants=participants,
        entries=entries, messages=msgs, memory=mem,
        author_name=author["name"] if author else None, instruction=instruction,
    )

    async def event_stream():
        yield f"data: {json.dumps({'type': 'start', 'speaker': speaker['name']}, ensure_ascii=False)}\n\n"
        async for evt in llm.stream_chat(chat):
            yield f"data: {json.dumps(evt, ensure_ascii=False)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


app.mount("/", StaticFiles(directory=config.STATIC_DIR, html=True), name="static")