import { emptyBook, storyView, changeStory } from '../core/story.js';
import { restoreLocal } from '../core/project.js';
import * as seed from './seed.js';

// P0：内存 + localStorage。接口形状对齐真实后端，P1 只换这一层。
// 只 mock「模型生成」与「持久化」。所有统计与检查由 core/ 真实计算，不经过本文件。

const KEY = 'voice-check-p0';
const clone = (v) => JSON.parse(JSON.stringify(v));

function initial() {
  return {
    worlds: clone(seed.worlds),
    currentWorldId: seed.currentWorldId,
    currentSceneByWorld: clone(seed.currentSceneByWorld),
    characters: clone(seed.characters),
    worldEntries: clone(seed.worldEntries),
    scenes: clone(seed.scenes),
    messages: clone(seed.messages),
    memory: clone(seed.memory),
    pending: clone(seed.pendingInsights),
  };
}

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // 旧版本没有世界观层，直接退回新种子，避免半旧结构混用
      if (parsed.worlds && parsed.scenes) return parsed;
    }
  } catch { /* 存储不可用时用种子 */ }
  return initial();
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 忽略配额 */ }
  for (const fn of listeners) fn(state);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetToSeed() {
  state = initial();
  persist();
}

const uid = (p) => p + Math.random().toString(36).slice(2, 9);
const ok = (v) => Promise.resolve(clone(v));

function activeScene() {
  const id = state.currentSceneByWorld[state.currentWorldId];
  return state.scenes.find((s) => s.id === id)
    ?? state.scenes.find((s) => s.worldId === state.currentWorldId)
    ?? null;
}

export const api = {
  restoreProjects(projects) {
    const next = clone(state);
    for (const p of projects) restoreLocal(next,p);
    localStorage.setItem(KEY,JSON.stringify(next));
    state = next;
    for (const fn of listeners) fn(state);
    return ok(true);
  },
  getStory: wid => ok(storyView(state.stories?.['w:'+wid] ?? emptyBook())),
  changeStory(data) {
    const key = 'w:' + state.currentWorldId;
    const book = clone(state.stories?.[key] ?? emptyBook());
    const view = changeStory(book, activeScene(), state.characters, data, uid('ev'));
    const next = { ...state, stories: { ...state.stories, [key]: book } };
    localStorage.setItem(KEY, JSON.stringify(next));
    state = next;
    for (const fn of listeners) fn(state);
    return ok(view);
  },
  // ── 世界观 ──
  listWorlds: () => ok(state.worlds),
  getCurrentWorldId: () => ok(state.currentWorldId),

  setCurrentWorld(id) {
    if (!state.worlds.some((w) => w.id === id)) return ok(null);
    state.currentWorldId = id;
    if (!state.currentSceneByWorld[id]) {
      const first = state.scenes.find((s) => s.worldId === id);
      if (first) state.currentSceneByWorld[id] = first.id;
    }
    persist();
    return ok(id);
  },

  saveWorld(world) {
    const i = state.worlds.findIndex((w) => w.id === world.id);
    let record;
    if (i >= 0) {
      state.worlds[i] = { ...state.worlds[i], ...world };
      record = state.worlds[i];
    } else {
      const id = world.id || uid('wd');
      record = { ...world, id };
      state.worlds.push(record);
      const sceneId = uid('s');
      state.scenes.push({
        id: sceneId, worldId: id, title: '未命名场景', location: '', time: '', goal: '',
        participants: [], authorAs: null,
      });
      state.currentSceneByWorld[id] = sceneId;
    }
    persist();
    return ok(record);
  },

  deleteWorld(id) {
    if (state.worlds.length <= 1) throw new Error('至少保留一个世界观');
    if (state.stories) delete state.stories['w:'+id];
    const sceneIds = state.scenes.filter((s) => s.worldId === id).map((s) => s.id);
    state.worlds = state.worlds.filter((w) => w.id !== id);
    state.worldEntries = state.worldEntries.filter((e) => e.worldId !== id);
    state.scenes = state.scenes.filter((s) => s.worldId !== id);
    state.messages = state.messages.filter((m) => !sceneIds.includes(m.sceneId));
    state.memory = state.memory.filter((m) => m.worldId !== id);
    state.pending = state.pending.filter((p) => p.worldId !== id);
    delete state.currentSceneByWorld[id];
    // 角色卡不删，只解除与该世界的绑定
    for (const c of state.characters) {
      if (c.originWorldId === id) c.originWorldId = null;
      if (c.worldRules) delete c.worldRules[id];
    }
    if (state.currentWorldId === id) state.currentWorldId = state.worlds[0].id;
    persist();
    return ok(id);
  },

  // ── 角色卡（全局库，不按世界观切分） ──
  listCharacters: () => ok(state.characters),
  getCharacter: (id) => ok(state.characters.find((c) => c.id === id) ?? null),

  saveCharacter(card) {
    const i = state.characters.findIndex((c) => c.id === card.id);
    if (i >= 0) state.characters[i] = { ...state.characters[i], ...card };
    else state.characters.push({ ...card, id: card.id || uid('c') });
    persist();
    return ok(card);
  },

  deleteCharacter(id) {
    const removed = state.characters.find((c) => c.id === id);
    state.characters = state.characters.filter((c) => c.id !== id);
    for (const s of state.scenes) s.participants = s.participants.filter((p) => p !== id);
    persist();
    return ok(removed);
  },

  // ── 记忆（按世界观隔离，剧情属于某一本） ──
  listMemory: (characterId, worldId) =>
    ok(state.memory.filter((m) =>
      (!characterId || m.characterId === characterId) && (!worldId || m.worldId === worldId))),

  saveMemory(entry) {
    const i = state.memory.findIndex((m) => m.id === entry.id);
    const stamped = { worldId: state.currentWorldId, ...entry };
    if (i >= 0) state.memory[i] = { ...state.memory[i], ...stamped };
    else state.memory.push({ ...stamped, id: entry.id || uid('mem') });
    persist();
    return ok(stamped);
  },

  deleteMemory(id) {
    const removed = state.memory.find((m) => m.id === id);
    state.memory = state.memory.filter((m) => m.id !== id);
    persist();
    return ok(removed);
  },

  // ── 世界书（按世界观过滤） ──
  listWorld: (worldId) =>
    ok(state.worldEntries.filter((e) => !worldId || e.worldId === worldId)),

  saveWorldEntry(entry) {
    const i = state.worldEntries.findIndex((w) => w.id === entry.id);
    const stamped = { worldId: state.currentWorldId, ...entry };
    if (i >= 0) state.worldEntries[i] = { ...state.worldEntries[i], ...stamped };
    else state.worldEntries.push({ ...stamped, id: entry.id || uid('w') });
    persist();
    return ok(stamped);
  },

  deleteWorldEntry(id) {
    const removed = state.worldEntries.find((w) => w.id === id);
    state.worldEntries = state.worldEntries.filter((w) => w.id !== id);
    persist();
    return ok(removed);
  },

  // ── 场景 ──
  getScene: () => ok(activeScene()),
  listScenes: (worldId) => ok(state.scenes.filter((s) => !worldId || s.worldId === worldId)),

  setCurrentScene(id) {
    const s = state.scenes.find((x) => x.id === id);
    if (!s) return ok(null);
    state.currentSceneByWorld[s.worldId] = id;
    state.currentWorldId = s.worldId;
    persist();
    return ok(s);
  },

  saveScene(patch) {
    const cur = activeScene();
    if (!cur) return ok(null);
    const i = state.scenes.findIndex((s) => s.id === cur.id);
    state.scenes[i] = { ...cur, ...patch, worldId: cur.worldId };
    persist();
    return ok(state.scenes[i]);
  },

  createScene(worldId) {
    const id = uid('s');
    const scene = {
      id, worldId: worldId || state.currentWorldId, title: '新场景',
      location: '', time: '', goal: '', participants: [], authorAs: null,
    };
    state.scenes.push(scene);
    state.currentSceneByWorld[scene.worldId] = id;
    persist();
    return ok(scene);
  },

  // ── 消息 ──
  listMessages: (sceneId) => ok(state.messages.filter((m) => !sceneId || m.sceneId === sceneId)),

  addMessages(list) {
    const sceneId = activeScene()?.id;
    if (list.some(m => m.sceneId && m.sceneId !== sceneId)) throw new Error('场景已切换');
    const stamped = list.map((m, i) => ({
      ...m, witnesses: [...activeScene().participants], id: m.id || uid('m'), sceneId: m.sceneId || sceneId, createdAt: Date.now() + i,
    }));
    state.messages.push(...stamped);
    persist();
    return ok(stamped);
  },

  updateMessage(id, patch) {
    const i = state.messages.findIndex((m) => m.id === id);
    if (i >= 0) state.messages[i] = { ...state.messages[i], ...patch };
    persist();
    return ok(state.messages[i]);
  },

  deleteMessage(id) {
    const removed = state.messages.find((m) => m.id === id);
    state.messages = state.messages.filter((m) => m.id !== id);
    const orphaned = state.pending.filter((p) => p.sourceMessageId === id);
    state.pending = state.pending.filter((p) => p.sourceMessageId !== id);
    persist();
    return ok({ removed, orphaned });
  },

  restoreMessage({ removed, orphaned }) {
    if (removed) {
      state.messages.push(removed);
      state.messages.sort((a, b) => a.createdAt - b.createdAt);
    }
    if (orphaned?.length) state.pending.push(...orphaned);
    persist();
    return ok(removed);
  },

  // ── 待确认认知 ──
  listPending: (worldId) => ok(state.pending.filter((p) => !worldId || p.worldId === worldId)),

  confirmPending(ids) {
    const chosen = state.pending.filter((p) => ids.includes(p.id));
    const written = chosen.map((p) => ({
      id: uid('mem'), characterId: p.characterId, worldId: p.worldId, kind: p.kind,
      subject: p.subject, content: p.content, visibility: p.visibility,
      sourceSceneId: activeScene()?.id,
    }));
    state.memory.push(...written);
    state.pending = state.pending.filter((p) => !ids.includes(p.id));
    persist();
    return ok(written);
  },

  dismissPending(id) {
    state.pending = state.pending.filter((p) => p.id !== id);
    persist();
    return ok(id);
  },

  // 唯一的假数据出口：模型回复。界面上必须标注这是演示数据。
  async generateReply({ speakerId }) {
    const pool = seed.replyPool[speakerId];
    if (!pool) return { action: '沉默', dialogue: '' };
    await new Promise((r) => setTimeout(r, 420));
    return clone(pool[Math.floor(Math.random() * pool.length)]);
  },
};