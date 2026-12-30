"""上下文拼装。原则：只给发言者完整卡，他人给简表；私有记忆绝不外泄。"""
import json

RECENT_TURNS = 12


def resolve_card(character: dict, world_id: str) -> dict:
    base = character.get("card") or {}
    rules = (character.get("worldRules") or {}).get(world_id) or {}
    return {
        "self_reference": base.get("self_reference") or {"allow": [], "deny": []},
        "catchphrase": base.get("catchphrase") or [],
        "register_deny": base.get("register_deny") or [],
        "max_sentence_len": base.get("max_sentence_len") or 0,
        "address": rules.get("address") or {},
        "knowledge_deny": rules.get("knowledge_deny") or [],
        "knowledge_notes": rules.get("knowledge_notes") or "",
    }


def _hits(entries: list[dict], recent_text: str) -> list[dict]:
    out = []
    for e in entries:
        if e.get("alwaysOn"):
            out.append(e)
        elif any(k and k in recent_text for k in e.get("keywords", [])):
            out.append(e)
    return out


def build_messages(*, speaker: dict, world: dict, scene: dict, participants: list[dict],
                   entries: list[dict], messages: list[dict], memory: list[dict],
                   author_name: str | None, instruction: str | None = None) -> list[dict]:
    wid = world["id"]
    card = resolve_card(speaker, wid)
    recent = messages[-RECENT_TURNS:]
    recent_text = "\n".join(m["content"] for m in recent)

    lines = [
        "这是小说创作中的虚构场景排练。你在扮演一个虚构角色，输出的是文学作品中的角色台词，不是现实建议。",
        f"作品世界观：《{world['name']}》。{world.get('summary', '')}",
        "",
        f"你扮演：{speaker['name']}",
        f"身份：{speaker.get('identity', '')}",
        f"性格：{speaker.get('personality', '')}",
        f"说话风格：{speaker.get('speech_style', '')}",
        "",
        "【语言硬约束，必须遵守】",
        f"自称只能用：{'、'.join(card['self_reference'].get('allow') or []) or '（不限）'}",
        f"禁止自称：{'、'.join(card['self_reference'].get('deny') or []) or '（无）'}",
        f"口头禅：{'、'.join(card['catchphrase']) or '（无）'}",
        f"禁用书面语：{'、'.join(card['register_deny']) or '（无）'}",
        f"单句不超过 {card['max_sentence_len'] or '不限'} 字",
    ]

    if card["address"]:
        lines.append("称呼规则：")
        for target, entry in card["address"].items():
            allow = "、".join(entry.get("allow") or []) or "不限"
            deny = "、".join(entry.get("deny") or []) or "无"
            lines.append(f"  对{target}：只能叫 {allow}；禁止叫 {deny}")

    if card["knowledge_deny"]:
        lines.append(f"你的认知里不存在这些事物，绝不能提及：{'、'.join(card['knowledge_deny'])}")
    if card["knowledge_notes"]:
        lines.append(f"认知边界：{card['knowledge_notes']}")

    others = [p for p in participants if p["id"] != speaker["id"]]
    if others:
        lines += ["", "【同场其他人，只给你公开档案】"]
        for o in others:
            rel = next((m["content"] for m in memory
                        if m["characterId"] == speaker["id"] and m["subject"] == o["name"]
                        and m["kind"] == "relation"), None)
            lines.append(f"  {o['name']}" + (f"；你对他的看法：{rel}" if rel else ""))

    mine = [m for m in memory if m["characterId"] == speaker["id"]]
    if mine:
        lines += ["", "【你记得的事】"]
        for m in mine:
            tag = "（只有你自己知道）" if m["visibility"] == "private" else ""
            lines.append(f"  {m['content']}{tag}")
    unknown = [m for m in mine if m["content"].startswith("不知道")]
    if unknown:
        lines.append("特别注意：上面标「不知道」的事，你确实不知道，不能说出来。")

    hit = _hits(entries, recent_text)
    if hit:
        lines += ["", "【世界设定】"]
        lines += [f"  {e['content']}" for e in hit]

    lines += ["", f"【场景】{scene.get('title', '')} · {scene.get('location', '')} · {scene.get('time', '')}",
              f"本场目标：{scene.get('goal', '')}"]

    lines.append("场景边界：" + scene.get("boundary", ""))
    lines.append("你此刻的个人目标：" + scene.get("goals", {}).get(speaker["id"], ""))
    if instruction:
        lines += ["", f"【导演指令】{instruction}"]

    lines += [
        "",
        "【输出格式】只输出一行，形如：（动作或神态）台词",
        "只演自己，可以拒绝、只做动作或（沉默）。只写旁人可见的动作，放在中文圆括号里，台词可省略，不要加角色名，不要引号，不要解释。",
        "保持这个人的语言指纹：句长、口头禅、语气词都要像他，不要写成通用助手腔。",
    ]

    system = "\n".join(lines)
    chat = [{"role": "system", "content": system}]
    for m in recent:
        if m["kind"] == "narration":
            chat.append({"role": "user", "content": f"[旁白] {m['content']}"})
        elif m["kind"] == "action":
            chat.append({"role": "user", "content": f"[{m['speaker']}的动作] {m['content']}"})
        elif m["kind"] == "dialogue":
            role = "assistant" if m["speaker"] == speaker["name"] else "user"
            content = m["content"] if role == "assistant" else f"{m['speaker']}：{m['content']}"
            chat.append({"role": role, "content": content})
    chat.append({"role": "user", "content": f"请以{speaker['name']}的身份接下一句。"})
    return chat