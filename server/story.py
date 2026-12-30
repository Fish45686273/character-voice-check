"""每个世界一份只追加事件记录。正史和平行线以事件 ID 序列引用记录。"""
from fastapi import HTTPException
from . import db


def read(c, wid):
    return db.get_state(c, 'story:'+wid, dict(revision=0, events={}, main=[], alt=None,
                                               undo=[], log=[]))


def path(book):
    return book['main'] if book['alt'] is None else book['alt']


def view(book):
    return dict(revision=book['revision'], parallel=book['alt'] is not None,
                events=[book['events'][i] for i in path(book)],
                main=[book['events'][i] for i in book['main']],
                base=book.get('base') if book['alt'] is not None else None,
                canUndo=(len(book['alt']) > book['base'] if book['alt'] is not None else bool(book['undo'])), log=book['log'][-20:])


def require(ok, detail='事件参数无效', code=422):
    if not ok:
        raise HTTPException(code, detail)


def check(book, scene, payload):
    require(payload.get('revision') == book['revision'] and payload.get('sceneId') == scene['id']
            and payload.get('worldId') == scene['worldId'] and payload.get('participants') == scene['participants'],
            '场景或剧情已改变，请刷新', 409)


def event(c, book, scene, data):
    cast = scene['participants']
    actor = data.get('actor')
    people = data.get('witnesses', cast)
    require(isinstance(people, list) and all(isinstance(i, str) and i in cast for i in people))
    authored = data.get('authored') is True and actor == scene.get('authorAs') and actor not in cast
    require(len(set(people)) == len(people) and (actor is None or actor in people or authored))
    names = {r['id']:r['name'] for r in c.execute('SELECT id,name FROM character')}
    require(all(i in names for i in people) and (actor is None or actor in names))
    rows = data.get('rows')
    require(isinstance(rows, list) and 1 <= len(rows) <= 2)
    for m in rows:
        require(isinstance(m, dict) and m.get('kind') in ('action','dialogue')
                and isinstance(m.get('content'), str) and m['content'].strip())
    effects = data.get('effects', [])
    require(isinstance(effects, list))
    changes = []
    for effect in effects:
        require(isinstance(effect, dict))
        owner, target, value = effect.get('owner'), effect.get('target'), effect.get('value')
        require(owner in people and (target is None or (target in people and target != owner))
                and isinstance(value, str) and value.strip())
        changes.append(dict(owner=owner, target=target, value=value.strip()))
    source = data.get('source')
    if source is not None:
        require(source in path(book) and actor in book['events'][source]['witnesses'],
                '转告人没有这段见闻')
    return dict(id=db.uid('ev'), sceneId=scene['id'], title=scene['title'], actor=actor,
                speaker=names.get(actor, '作者'), witnesses=people, effects=changes, source=source,
                rows=[dict(kind=m['kind'],content=m['content'].strip()) for m in rows], at=db.now_ms())


def apply(c, scene, data):
    wid = scene['worldId']
    book = read(c, wid)
    check(book, scene, data)
    op = data.get('op')
    line = path(book)
    old = line[-1] if line else None
    parallel = book['alt'] is not None
    if op == 'accept':
        e = event(c, book, scene, data)
        book['events'][e['id']] = e
        if not parallel:
            book['undo'].append(None)
        line.append(e['id'])
    elif op == 'fork':
        require(not parallel)
        before = data.get('before')
        require(before is None or (before in line and book['events'][before]['sceneId'] == scene['id']))
        book['alt'] = line[:line.index(before)] if before else line.copy()
        book['base'] = len(book['alt'])
    elif op == 'discard':
        require(parallel)
        book['alt'] = None
    elif op == 'promote':
        require(parallel and len(line) > book['base'], '请先在分支采纳新事件')
        book['undo'].append(book['main'])
        book['main'], book['alt'] = line, None
    elif op == 'undo':
        if parallel:
            require(len(line) > book['base'], '已到分叉点')
            line.pop()
        else:
            require(book['undo'], '没有可回退的操作')
            prior = book['undo'].pop()
            if prior is None:
                line.pop()
            else:
                book['main'] = prior
    else:
        raise HTTPException(422, '未知剧情操作')
    book['revision'] += 1
    book['log'].append(dict(op=op, old=old, new=path(book)[-1] if path(book) else None,
                            at=db.now_ms(), parallel=parallel))
    db.set_state(c, 'story:'+wid, book)
    return view(book)


def context(c, book, scene_id, actor):
    # 角色只看到转告的当句话，绝不沿 source 回填原文。
    rows, notes, latest = [], [], {}
    for key in path(book):
        e = book['events'][key]
        if actor not in e['witnesses']:
            continue
        if e['sceneId'] == scene_id:
            rows.extend(dict(m, speaker=e['speaker']) for m in e['rows'])
        words = ''.join('（'+m['content']+'）' if m['kind']=='action' else m['content'] for m in e['rows'])
        origin = '转述，未核实' if e['source'] else '亲历'
        notes.append(f"[{key} · {origin}] {e['speaker']}：{words}")
        for change in e['effects']:
            if change['owner'] == actor:
                latest[change['target']] = (key, change['value'])
    notes = notes[-40:]  # 长篇保留全部史料，限制普通见闻的提示长度
    for target, (key, value) in latest.items():
        other = c.execute('SELECT name FROM character WHERE id=?', (target,)).fetchone()
        if target is None or other:
            label = '延续目标' if target is None else '你对'+other['name']+'的态度'
            notes.append(f'{label}（依据 {key}）：{value}')
    return rows, notes
