"""Import one or more world snapshots into fresh namespaces in a single transaction."""
import json
import re
import uuid
from . import config, db
from .story import require

SCHEMA = json.loads((config.STATIC_DIR / 'core/project.json').read_text(encoding='utf8'))
UNSAFE = {'__proto__', 'constructor', 'prototype'}


def fresh():
    return 'copy_' + uuid.uuid4().hex


def validate(raw):
    ids, mapping = set(), {}

    def visit(x, t):
        if isinstance(t, list):
            require(isinstance(x, list) and len(x) <= 20000)
            return [visit(item, t[0]) for item in x]
        if isinstance(t, dict):
            require(isinstance(x, dict) and ('*' in t or x.keys() == t.keys()))
            require(all(k not in UNSAFE and len(k) <= 128 for k in x))
            return {k: visit(v, t.get('*') or t[k]) for k,v in x.items()}
        if t in SCHEMA:
            return visit(x, SCHEMA[t])
        if t.startswith('?'):
            return None if x is None else visit(x, t[1:])
        if t == 'int':
            require(type(x) is int and 0 <= x < 2**53)
        elif t == 'bool':
            require(type(x) is bool)
        else:
            require(isinstance(x, str) and len(x) <= 60000 and '\x00' not in x)
            if t in ('name', 'word'):
                require(x.strip() and (t != 'word' or len(x) <= 256))
            if t.startswith('='):
                require(x in t[1:].split('|'))
            if t[0] in '#@':
                require(x not in UNSAFE and re.fullmatch('[a-zA-Z0-9_-]{1,90}', x))
                key = (t[1:], x)
                if t[0] == '#':
                    require(key not in ids)
                    ids.add(key)
                if key not in mapping:
                    mapping[key] = fresh()
                return mapping[key]
        return x

    p = visit(raw,'project')
    require(ids == mapping.keys(), '备份含失效引用')
    require(len({a['name'].strip() for a in p['characters']}) == len(p['characters']))
    for s in p['scenes']:
        cast = s['participants']
        goals = [g['actor'] for g in s['goals']]
        require(len(set(cast)) == len(cast) <= 10 and len(set(goals)) == len(goals) and set(goals) <= set(cast))
    base, main, alt = p['base'], p['main'], p['alternate']
    require(not alt if base is None else base <= len(main))
    for line in [main] + ([] if base is None else [main[:base]+alt]):
        sources = {}
        for e in line:
            people = e['witnesses']
            require(len(set(people)) == len(people) and 1 <= len(e['rows']) <= 2)
            require(not e['source'] or e['actor'] in sources.get(e['source'], []))
            for change in e['effects']:
                owner, target = change['owner'], change['target']
                require(owner in people and (not target or target in people and owner != target))
            sources[e['id']] = people
    return p


def restore(c, raw):
    p = validate(raw)
    wid = fresh()
    name = p['name'] + '（副本）'
    c.execute('INSERT INTO world VALUES(?,?,?,(SELECT count(*) FROM world))', (wid,name,p['summary']))
    for a in p['characters']:
        c.execute('INSERT INTO character VALUES(?,?,?,?,?,?,?,?,?)',
                  (a['id'],a['name'],a['tint'],wid,a['identity'],a['personality'],a['speech_style'],
                   json.dumps(a['card']),json.dumps({wid:a['rules']})))
    for s in p['scenes']:
        direction = dict(boundary=s['boundary'],goals={g['actor']:g['value'] for g in s['goals']})
        c.execute('INSERT INTO scene(id,world_id,title,location,time,goal,participants_json,author_as,direction) VALUES(?,?,?,?,?,?,?,?,?)',
                  (s['id'],wid,s['title'],s['location'],s['time'],s['goal'],json.dumps(s['participants']),
                   s['authorAs'],json.dumps(direction)))
    for m in p['messages']:
        c.execute('INSERT INTO message(id,scene_id,speaker,kind,content,created_at,witnesses) VALUES(?,?,?,?,?,?,?)',
                  (m['id'],m['sceneId'],m['speaker'],m['kind'],m['content'],m['createdAt'],json.dumps(m['witnesses'])))
    for w in p['entries']:
        c.execute('INSERT INTO world_entry VALUES(?,?,?,?,?)',
                  (w['id'],wid,json.dumps(w['keywords']),w['content'],w['alwaysOn']))
    for table, source in [('memory','sourceSceneId'),('pending','sourceMessageId')]:
        for m in p[table]:
            c.execute(f'INSERT INTO {table} VALUES(?,?,?,?,?,?,?,?)',
                      (m['id'],m['characterId'],wid,m['kind'],m['subject'],m['content'],m['visibility'],m[source]))
    main = [e['id'] for e in p['main']]
    base = p['base']
    alt = None if base is None else main[:base]+[e['id'] for e in p['alternate']]
    book = dict(main=main,alt=alt,base=base,revision=0,log=[],undo=[],
                events={e['id']:e for e in p['main']+p['alternate']})
    db.set_state(c,'story:'+wid,book)
    current = db.get_state(c,'current_scene_by_world',{})
    current[wid] = p['active']
    db.set_state(c,'current_scene_by_world',current)
    db.set_state(c,'current_world_id',wid)
    return wid
