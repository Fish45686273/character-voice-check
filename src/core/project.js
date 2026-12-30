import { resolveCard } from './card.js';

function require(ok, message = '备份结构或引用无效') {
  if (!ok) throw new Error(message);
}
const fresh = () => 'copy_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
const safe = k => !['__proto__','constructor','prototype'].includes(k);
export async function projectSchema() {
  return (await fetch(new URL('./project.json',import.meta.url))).json();
}

// 唯一标识与引用分类型建表。遍历后才检查前向引用。
export function validateProject(input, schema, rekey = false) {
  const ids = new Set(), refs = new Map();
  function visit(x,t) {
    if (Array.isArray(t)) {
      require(Array.isArray(x) && x.length <= 20000);
      return x.map(v => visit(v,t[0]));
    }
    if (typeof t === 'object') {
      require(x && typeof x === 'object' && !Array.isArray(x));
      const keys = Object.keys(x);
      require(t['*'] || keys.length === Object.keys(t).length);
      return Object.fromEntries(keys.map(k => {
        require(safe(k) && k.length <= 128 && (t['*'] || Object.hasOwn(t,k)));
        return [k,visit(x[k],t['*'] ?? t[k])];
      }));
    }
    if (Object.hasOwn(schema,t)) return visit(x,schema[t]);
    if (t.startsWith('?')) return x === null ? null : visit(x,t.slice(1));
    if (t === 'int') require(Number.isSafeInteger(x) && x >= 0);
    else if (t === 'bool') require(typeof x === 'boolean');
    else {
      require(typeof x === 'string' && x.length <= 60000 && !x.includes('\0'));
      if (t === 'name' || t === 'word') require(x.trim() && x.length <= (t === 'word' ? 256 : 60000));
      if (t.startsWith('=')) require(t.slice(1).split('|').includes(x));
      if (t[0] === '#' || t[0] === '@') {
        require(/^[a-zA-Z0-9_-]{1,90}$/.test(x) && safe(x));
        const key = t.slice(1)+':'+x;
        if (t[0] === '#') {
          require(!ids.has(key),'编号重复');
          ids.add(key);
        }
        if (!refs.has(key)) refs.set(key,rekey ? fresh() : x);
        return refs.get(key);
      }
    }
    return x;
  }
  const p = visit(input,'project');
  require([...refs.keys()].every(k => ids.has(k)),'缺少被引用的角色、场景或事件');
  const unique = a => a.length === new Set(a).size;
  require(unique(p.characters.map(c => c.name.trim())),'同一世界内角色姓名重复，请先区分角色');
  for (const s of p.scenes) {
    require(s.participants.length <= 10 && unique(s.participants) && unique(s.goals.map(g => g.actor)));
    require(s.goals.every(g => s.participants.includes(g.actor)));
  }
  require(p.base === null ? !p.alternate.length : p.base <= p.main.length);
  function checkLine(events) {
    const seen = new Map();
    for (const e of events) {
      require(unique(e.witnesses) && e.rows.length && e.rows.length <= 2);
      require(!e.source || seen.get(e.source)?.includes(e.actor),'转告来源无效');
      require(e.effects.every(v => e.witnesses.includes(v.owner) &&
        (!v.target || (v.target !== v.owner && e.witnesses.includes(v.target)))),'关系缺少见闻依据');
      seen.set(e.id,e.witnesses);
    }
  }
  checkLine(p.main);
  if (p.base !== null) checkLine([...p.main.slice(0,p.base),...p.alternate]);
  return p;
}

export async function snapshot(state,api) {
  const wid = state.currentWorldId;
  const world = state.worlds.find(w => w.id === wid);
  const scenes = state.scenes.map(s => ({ id:s.id,title:s.title,location:s.location,time:s.time,goal:s.goal,
    boundary:s.boundary ?? '', participants:s.participants,authorAs:s.authorAs || null,
    goals:s.participants.filter(i => s.goals?.[i]).map(actor => ({actor,value:s.goals[actor]})) }));
  const groups = await Promise.all(scenes.map(s => api.listMessages(s.id)));
  const messages = groups.flat().map(({id,sceneId,speaker,kind,content,createdAt,witnesses = []}) =>
    ({id,sceneId,speaker,kind,content,createdAt,witnesses}));
  const entries = state.worldEntries.map(({id,keywords,content,alwaysOn}) => ({id,keywords,content,alwaysOn:!!alwaysOn}));
  const common = ({id,characterId,kind,subject,content,visibility}) => ({id,characterId,kind,subject,content,visibility});
  const memory = state.memory.map(m => ({...common(m),sourceSceneId:scenes.some(s => s.id === m.sourceSceneId) ? m.sourceSceneId : null}));
  const pending = state.pending.map(m => ({...common(m),sourceMessageId:messages.some(s => s.id === m.sourceMessageId) ? m.sourceMessageId : null}));
  const strip = e => ({...e,rows:e.rows.map(({kind,content}) => ({kind,content}))});
  const { events, base } = state.story;
  const main = state.story.main.map(strip);
  const alternate = base === null ? [] : events.slice(base).map(strip);
  const used = new Set([...scenes.flatMap(s => [...s.participants,s.authorAs]),
    ...[...memory,...pending].map(m => m.characterId),...messages.flatMap(m => m.witnesses),
    ...[...main,...alternate].flatMap(e => [e.actor,...e.witnesses])]);
  const characters = state.characters.filter(c => c.originWorldId === wid || c.worldRules?.[wid] || used.has(c.id)).map(c => {
    const {address, knowledge_deny, knowledge_notes,...card} = resolveCard(c,wid);
    const {id,name,tint,identity,personality,speech_style} = c;
    return {id,name,tint,identity,personality,speech_style,card,
      rules:{address,knowledge_deny,knowledge_notes,references:c.worldRules?.[wid]?.references ?? []}};
  });
  const pack = {format:'voice-world-v1',name:world.name,summary:world.summary ?? '',active:state.scene.id,
    characters,scenes,entries,messages,memory,pending,main,base,alternate};
  return validateProject(pack,await projectSchema());
}

export function restoreLocal(next, p) {
  const worldId = fresh();
  next.worlds.push({id:worldId,name:p.name+'（副本）',summary:p.summary});
  next.currentSceneByWorld[worldId] = p.active;
  next.currentWorldId = worldId;
  for (const {rules,...c} of p.characters)
    next.characters.push({...c,originWorldId:worldId,worldRules:{[worldId]:rules}});
  for (const s of p.scenes) next.scenes.push({...s,worldId,goals:Object.fromEntries(s.goals.map(g => [g.actor,g.value]))});
  for (const key of ['memory','pending','entries'])
    for (const row of p[key]) next[key === 'entries' ? 'worldEntries' : key].push({...row,worldId});
  next.messages.push(...p.messages);
  next.stories ??= {};
  next.stories['w:'+worldId] = {main:p.main,alt:p.base === null ? null : [...p.main.slice(0,p.base),...p.alternate],
    base:p.base,undo:[],log:[],revision:0};
}
