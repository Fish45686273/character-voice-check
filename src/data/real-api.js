// 真实后端适配器。方法名与 mock-api 一致，切换时上层不改。
const TOKEN_KEY = 'voice-check-token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setToken(v) {
  try { localStorage.setItem(TOKEN_KEY, v || ''); } catch { /* 忽略 */ }
}

function headers(json = true) {
  const h = {};
  if (json) h['Content-Type'] = 'application/json';
  const t = getToken();
  if (t) h['X-Access-Token'] = t;
  return h;
}

async function req(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: headers(body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) throw new Error('访问口令不正确，请在设置页填写');
  if (!res.ok) {
    let detail = `${res.status}`;
    try { detail = (await res.json()).detail ?? detail; } catch { /* 非 JSON */ }
    throw new Error(detail);
  }
  return res.status === 204 ? null : res.json();
}

export function createRealApi(notify) {
  const write = async (method, path, body) => {
    const out = await req(method, path, body);
    notify?.();
    return out;
  };

  return {
    mode: 'real',
    restoreProjects: projects => write('POST','/api/restore-projects',projects),
    getStory: wid => req('GET', '/api/story?world_id=' + encodeURIComponent(wid)),
    changeStory: data => write('POST', '/api/story', data),

    listWorlds: () => req('GET', '/api/worlds'),
    getCurrentWorldId: () => req('GET', '/api/current-world'),
    setCurrentWorld: (id) => write('PUT', '/api/current-world', { id }),
    saveWorld: (w) => write('POST', '/api/worlds', w),
    deleteWorld: (id) => write('DELETE', `/api/worlds/${id}`),

    listCharacters: () => req('GET', '/api/characters'),
    getCharacter: async (id) => (await req('GET', '/api/characters')).find((c) => c.id === id) ?? null,
    saveCharacter: (c) => write('POST', '/api/characters', c),
    deleteCharacter: (id) => write('DELETE', `/api/characters/${id}`),

    listMemory: (characterId, worldId) => {
      const q = new URLSearchParams();
      if (characterId) q.set('character_id', characterId);
      if (worldId) q.set('world_id', worldId);
      return req('GET', `/api/memory?${q}`);
    },
    saveMemory: (m) => write('POST', '/api/memory', m),
    deleteMemory: (id) => write('DELETE', `/api/memory/${id}`),

    listWorld: (worldId) => req('GET', `/api/world-entries?world_id=${worldId ?? ''}`),
    saveWorldEntry: (e) => write('POST', '/api/world-entries', e),
    deleteWorldEntry: (id) => write('DELETE', `/api/world-entries/${id}`),

    getScene: () => req('GET', '/api/scene'),
    listScenes: (worldId) => req('GET', `/api/scenes?world_id=${worldId ?? ''}`),
    setCurrentScene: (id) => write('PUT', '/api/current-scene', { id }),
    saveScene: (patch) => write('PUT', '/api/scene', patch),
    createScene: (worldId) => write('POST', '/api/scenes', { worldId }),

    listMessages: (sceneId) => req('GET', `/api/messages?scene_id=${sceneId ?? ''}`),
    addMessages: (list) => write('POST', '/api/messages', list),
    updateMessage: (id, patch) => write('PATCH', `/api/messages/${id}`, patch),
    deleteMessage: (id) => write('DELETE', `/api/messages/${id}`),
    restoreMessage: (payload) => write('POST', '/api/messages/restore', payload),

    listPending: (worldId) => req('GET', `/api/pending?world_id=${worldId ?? ''}`),
    confirmPending: (ids) => write('POST', '/api/pending/confirm', { ids }),
    dismissPending: (id) => write('DELETE', `/api/pending/${id}`),

    resetToSeed: () => write('POST', '/api/reset', {}),

    getModelConfig: () => req('GET', '/api/model-config'),
    setModelConfig: (cfg) => req('PUT', '/api/model-config', cfg),
    testModel: () => req('POST', '/api/model-test', {}),

    // SSE 流式。onDelta 逐字回调；signal 用于中断。
    async streamReply({ worldId, revision, sceneId, participants, before, speakerId, instruction, onDelta, signal }) {
      const res = await fetch('/api/generate', {
        method: 'POST', headers: headers(), signal,
        body: JSON.stringify({ worldId, revision, sceneId, participants, before, speakerId, instruction }),
      });
      if (res.status === 401) throw new Error('访问口令不正确，请在设置页填写');
      if (!res.ok || !res.body) throw new Error(`生成失败：${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let final = null;
      let failure = null;

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          let evt;
          try { evt = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (evt.type === 'delta') onDelta?.(evt.text);
          else if (evt.type === 'error') failure = evt.message;
          else if (evt.type === 'done') final = evt;
        }
      }
      if (failure) throw new Error(failure);
      if (!final) throw new Error('模型没有返回内容');
      return final;
    },
  };
}