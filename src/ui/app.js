import { reader } from './speech.js';
import { eventMessages } from '../core/story.js';
import { storyPanel, reviewPanel } from './story.js';
import { chooseSpeaker, splitTurn } from '../core/director.js';
import { h, mount, avatar, toast, emptyState } from './dom.js';
import { icon } from './icons.js';
import { api, subscribe, resetToSeed, initBackend, mode, setToken } from '../data/api.js';
import { settings, subscribeSettings, applySettings } from '../data/settings.js';
import { setThresholds } from '../core/distance.js';
import { isCrossWorld, needsWorldRules } from '../core/card.js';
import { analyze } from './analysis.js';
import { createRouter } from './router.js';
import { createFlipDrawer } from './motion/flip.js';
import { renderCharacterDrawer } from './drawers/character.js';
import { renderSceneDrawer } from './drawers/scene.js';
import { renderWorldsDrawer } from './drawers/worlds.js';

const el = {
  brandBtn: document.getElementById('brandBtn'),
  railItems: document.getElementById('railItems'),
  railCapsule: document.getElementById('railCapsule'),
  dock: document.getElementById('dock'),
  library: document.getElementById('library'),
  libraryScroll: document.getElementById('libraryScroll'),
  charSearch: document.getElementById('charSearch'),
  stageHead: document.getElementById('stageHead'),
  stageBody: document.getElementById('stageBody'),
  stageFoot: document.getElementById('stageFoot'),
  inspector: document.getElementById('inspector'),
  inspectorBody: document.getElementById('inspectorBody'),
  toggleLibrary: document.getElementById('toggleLibrary'),
  toggleInspector: document.getElementById('toggleInspector'),
  openScene: document.getElementById('openScene'),
  drawer: document.getElementById('drawer'),
  drawerPanel: document.getElementById('drawerPanel'),
  scrim: document.getElementById('scrim'),
};

let state = null;
let analysis = null;
let namedSpeaker = null;
let searchTerm = '';
let onlyThisWorld = false;
let pendingRender = false;
let renderVersion = 0;

const drawer = createFlipDrawer({ drawer: el.drawer, panel: el.drawerPanel, scrim: el.scrim });

const router = createRouter({
  railItems: el.railItems,
  dock: el.dock,
  capsuleEl: el.railCapsule,
  onChange: () => {
    if (activePanel) showPanel(null);
    el.stageBody.scrollTop = el.inspectorBody.scrollTop = 0;
    render();
  },
});

const worldName = (id) => state?.worlds.find((w) => w.id === id)?.name ?? '（已删除）';

function scope() {
  return { sceneId: state.scene.id, worldId: state.currentWorldId, participants: state.scene.participants,
    revision: state.story.revision };
}

const actions = {
  history() {
    drawer.show(null, panel => storyPanel(panel, ctx()));
  },
  review() {
    drawer.show(null, panel => reviewPanel(panel, ctx(), turn));
  },
  async changeStory(op, before) {
    if (turn) return toast('请先处理草稿');
    const input = { ...scope(), op, before };
    try {
      await api.changeStory(input);
      drawer.hide();
      toast(({fork:'已进入平行线',discard:'已回到正史',promote:'已采纳分支，可回退',undo:'已回退'})[op]);
    } catch (e) { actions.reportError(e); }
  },
  go: (id) => router.go(id),
  closePanel: () => { if (activePanel) showPanel(null); },
  notify: (msg) => toast(msg),
  reportError: (err) => toast(err?.message || String(err), null, null, 6000),
  closeDrawer: () => drawer.hide(),
  setNamed: (id) => { namedSpeaker = id; },
  worldName,

  async switchWorld(id) {
    await api.setCurrentWorld(id);
    namedSpeaker = null;
    toast(`已切到《${worldName(id)}》`);
  },
  async switchScene(id) { await api.setCurrentScene(id); namedSpeaker = null; },
  async createScene() { await api.createScene(state.currentWorldId); toast('已新建场景'); },
  async saveWorld(world) {
    if (state.story.parallel) return toast('请先退出平行线再修改书架');
    return await api.saveWorld(world);
  },
  async deleteWorld(id) {
    if (state.story.parallel) return toast('请先退出平行线再修改书架');
    if (!confirm('删除《'+worldName(id)+'》及其场景、剧情和记忆？请先备份。')) return;
    try { await api.deleteWorld(id); toast('世界观已删除，角色卡保留'); }
    catch (err) { actions.reportError(err); }
  },

  openCharacter(id, trigger) {
    if (state.story.parallel) return toast('平行线共用基础设定，请先退出平行线再修改');

    drawer.show(trigger, (panel) => renderCharacterDrawer(panel, ctx(), id));
  },
  openScene(trigger) {
    if (state.story.parallel) return toast('平行线共用基础设定，请先退出平行线再修改');

    drawer.show(trigger, (panel) => renderSceneDrawer(panel, ctx()));
  },
  openWorlds(trigger) {
    drawer.show(trigger, (panel) => renderWorldsDrawer(panel, ctx()));
  },

  async send(text) {
    if (turn) return;
    const scene = state.scene;
    const mine = splitTurn(text, analysis.authorName ?? '作者');
    const target = analysis.inScene.find(c => c.id === namedSpeaker);
    if (!mine.length) return;
    const actor = analysis.authorName ? scene.authorAs : null;
    const result = await api.changeStory({ ...scope(), op: 'accept', actor, authored: true, rows: mine });
    if (state.scene.id !== scene.id) return;
    state.story = result;
    if (target && scene.id === state.scene.id) await rehearse(target);
  },

  step(auto) {
    const target = auto ? chooseSpeaker(analysis.inScene, state.messages, state.scene)
      : analysis.inScene.find(c => c.id === namedSpeaker);
    if (!target) return toast('请先在场景设置中添加可演绎的角色');
    return rehearse(target);
  },

  rewrite(id, instruction = '只重写该句台词，不写动作。') {
    if (state.story.parallel) return toast('平行线不能改写共用旧稿');
    const msg = state.messages.find(m => m.id === id);
    const target = analysis.inScene.find(c => c.name === msg?.speaker);
    if (!target) return toast('该角色不在场');
    return rehearse(target, id, instruction);
  },

  cancelTurn() {
    if (turn?.saving) return;
    reader.clear();
    turn?.controller?.abort();
    turn = turn?.previous ?? null;
    render();
  },

  retry() {
    if (turn && !turn.controller && !turn.saving) return rehearse(turn.target, turn.before, turn.instruction, turn);
  },

  async accept() {
    const t = turn;
    if (!t || t.controller || t.saving) return;
    const rows = splitTurn(t.text, t.target.name);
    if (!rows.length) return toast('请填写动作或台词');
    t.saving = true;
    try {
      if (t.before) {
        await api.updateMessage(t.before, { content: t.text.trim(), sceneId: t.sceneId });
      } else {
        await api.changeStory({ ...t.scope, op: 'accept', actor: t.target.id, rows, ...t.review });
      }
      if (turn === t) turn = null;
    } catch (err) { t.saving = false; actions.reportError(err); }
  },

  editMessage(id) {
    if (state.story.parallel) return toast('平行线不能改写共用旧稿');
    const msg = state.messages.find((m) => m.id === id);
    if (!msg) return;
    const ta = h('textarea', { class: 'textarea', rows: '5' }, msg.content);
    drawer.show(null, (panel) => mount(panel,
      h('div', { class: 'drawer-head' },
        h('h2', { class: 'grow' }, '手动改写'),
        h('button', {
          class: 'btn btn-primary btn-sm',
          onclick: async () => { await api.updateMessage(id, { content: ta.value.trim() }); drawer.hide(); },
        }, '保存'),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => drawer.hide() }, '取消')),
      h('div', { class: 'drawer-body' }, ta)));
  },

  async deleteMessage(id) {
    if (state.story.parallel) return toast('平行线不能删除共用旧稿');
    const idx = state.messages.findIndex((m) => m.id === id);
    if (idx < 0) return;
    const targets = [state.messages[idx]];
    const prev = state.messages[idx - 1];
    if (prev && prev.kind === 'action' && prev.speaker === targets[0].speaker) targets.unshift(prev);

    const removed = [];
    const orphaned = [];
    for (const t of targets) {
      const r = await api.deleteMessage(t.id);
      if (r.removed) removed.push(r.removed);
      orphaned.push(...(r.orphaned ?? []));
    }
    toast(`已删除 ${removed.length} 条，统计已重算`, '撤销', async () => {
      for (const r of removed) await api.restoreMessage({ removed: r, orphaned: [] });
      if (orphaned.length) await api.restoreMessage({ removed: null, orphaned });
    });
  },

  async confirmPending(ids) {
    if (state.story.parallel) return toast('请先退出平行线');
    const written = await api.confirmPending(ids);
    toast(`已写回 ${written.length} 条认知`);
  },

  async saveCharacter(draft) { await api.saveCharacter(draft); },

  exportCharacter(c) {
    const payload = {
      format: 'voice-check-character', version: 1,
      name: c.name, tint: c.tint, identity: c.identity, personality: c.personality,
      speech_style: c.speech_style, card: c.card, worldRules: c.worldRules,
      originWorldName: worldName(c.originWorldId),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `${c.name || '角色'}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('已导出角色卡。世界约束按世界观名标注，导入方需自行对应。');
  },

  importCharacter() {
    if (state.story.parallel) return toast('平行线共用基础设定，请先退出平行线再修改');

    const input = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (data.format !== 'voice-check-character') throw new Error('不是本工具导出的角色卡');
        if (!data.name?.trim()) throw new Error('角色卡缺少姓名');
        const match = state.worlds.find((w) => w.name === data.originWorldName);
        await api.saveCharacter({
          name: data.name.trim(), tint: data.tint || 'indigo',
          originWorldId: match?.id ?? state.currentWorldId,
          identity: data.identity || '', personality: data.personality || '', speech_style: data.speech_style || '',
          card: data.card || {}, worldRules: data.worldRules || {},
        });
        toast(match ? `已导入「${data.name}」` : `已导入「${data.name}」，原世界观《${data.originWorldName}》不存在，暂归当前世界`);
      } catch (err) { actions.reportError(err); }
      finally { input.remove(); }
    });
    document.body.append(input);
    input.click();
  },
  async addMemory(entry, after) { await api.saveMemory(entry); after?.(); },
  async deleteMemory(id, after) {
    const removed = await api.deleteMemory(id);
    after?.();
    toast('记忆已删除', '撤销', async () => { await api.saveMemory(removed); after?.(); });
  },

  async saveScene(scenePatch, entries) {
    await api.saveScene(scenePatch);
    const keep = new Set(entries.map((w) => w.id));
    for (const w of state.worldEntries) if (!keep.has(w.id)) await api.deleteWorldEntry(w.id);
    for (const w of entries) await api.saveWorldEntry(w);
    if (!scenePatch.participants.includes(namedSpeaker)) namedSpeaker = scenePatch.participants[0] ?? null;
  },

  async resetAll() {
    if (state.story.parallel) return toast('平行线共用基础设定，请先退出平行线再修改');
    if (!confirm('恢复示例会清空所有世界、场景和个人数据。已备份并继续？')) return;
    reader.reset();
    turn?.controller?.abort();
    turn = null;
    await resetToSeed();
    namedSpeaker = null;
    toast('已恢复示例数据');
  },
  backendMode: () => mode,
};

// 草稿只存在当前页面。即使底层请求无法取消，也不接收迟到的结果。
let turn = null;
async function rehearse(target, before = null, instruction = null, previous = null) {
  if (turn !== previous) return toast('请先处理当前草稿');
  const { id: sceneId, participants } = state.scene;
  const controller = new AbortController();
  const review = previous?.review.witnesses ? { witnesses: previous.review.witnesses } : {};
  const t = turn = { scope: scope(), review, sceneId, participants, controller, previous,
    target, before, instruction, text: '' };
  render();
  try {
    const speakerId = target.id;
    const result = mode === 'real'
      ? await api.streamReply({ ...t.scope, speakerId, before, instruction, signal: controller.signal,
          onDelta: chunk => {
            if (turn !== t) return;
            t.text += chunk;
            const live = el.stageFoot.querySelector('textarea');
            if (live) live.value = t.text;
          } })
      : { reply: await api.generateReply({ speakerId }) };
    if (turn !== t) return;
    const { action, dialogue } = result.reply;
    t.text = ((action && !before ? '（' + action + '）' : '') + (dialogue || '')).trim();
    if (!t.text) throw new Error('没有可用内容，请重试');
    t.controller = t.previous = null;
    if (result.censor?.suspected) toast('疑似模型拒答，请检查草稿');
  } catch (err) {
    if (turn !== t) return;
    turn = previous;
    actions.reportError(err);
  }
  render();
}

function ctx() {
  return {
    state, analysis, actions, turn,
    body: el.stageBody, foot: el.stageFoot,
    head: el.stageHead, inspector: el.inspectorBody,
  };
}

function renderLibrary() {
  const term = searchTerm.trim().toLowerCase();
  const wid = state.currentWorldId;
  const all = state.characters.filter((c) => {
    if (term && !c.name.toLowerCase().includes(term)) return false;
    if (onlyThisWorld && c.originWorldId !== wid) return false;
    return true;
  });
  const onStage = new Set(state.scene?.participants ?? []);

  const row = (c, showDot) => {
    const cross = isCrossWorld(c, wid);
    return h('button', { class: 'char-row', onclick: (e) => actions.openCharacter(c.id, e.currentTarget) },
      avatar(c.name, c.tint),
      h('span', { class: 'char-name' },
        h('span', {}, c.name),
        h('span', { class: 'origin-tag', dataset: { cross: String(cross) } },
          cross ? `跨 · ${worldName(c.originWorldId)}` : worldName(c.originWorldId))),
      showDot ? h('span', { class: 'dot', dataset: { on: String(onStage.has(c.id)) } }) : null
    );
  };

  mount(el.libraryScroll,
    h('div', { class: 'section-label' },
      h('span', {}, `角色库 ${state.characters.length}`),
      h('div', { class: 'row', style: { gap: '2px' } },
        h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': '导入角色卡', title: '导入 JSON 角色卡', onclick: () => actions.importCharacter() }, icon('export', 14)),
        h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': '新建角色', onclick: () => actions.openCharacter(null, null) }, icon('plus', 15)))),
    h('label', { class: 'switch tiny', style: { padding: '2px 6px 8px' } },
      h('input', { type: 'checkbox', checked: onlyThisWorld, onchange: (e) => { onlyThisWorld = e.target.checked; renderLibrary(); } }),
      h('span', { class: 'faint' }, '只看本书角色')),
    all.length ? all.map((c) => row(c, true)) : emptyState('rehearsal', '没有匹配的角色。', null, null),
    h('div', { class: 'onstage-block' },
      h('div', { class: 'section-label' }, h('span', {}, `本场角色 ${(state.scene?.participants ?? []).length}/10`)),
      analysis.inScene.length
        ? analysis.inScene.map((c) => row(c, false))
        : h('div', { class: 'tiny faint' }, '还没有角色上场。'),
      h('div', { class: 'tiny faint', style: { padding: '4px 6px' } },
        '只对本场角色计算区分度。')),
    h('button', { class: 'btn btn-ghost btn-sm', style: { width: '100%', marginTop: '8px' }, onclick: () => actions.resetAll() },
      icon('reset', 14), '恢复示例数据')
  );
}

function renderHead() {
  const v = router.view();
  const s = state.scene;
  const worldBtn = h('button', {
    class: 'btn world-select', 'aria-label': '打开书架，切换或新建世界观',
    title: '书架：切换或新建世界观',
    onclick: (e) => actions.openWorlds(e.currentTarget),
  }, icon('scene', 14), h('span', { class: 'book-title' }, `《${worldName(state.currentWorldId)}》`));

  const sceneSelect = state.scenes.length > 1
    ? h('select', {
        class: 'select scene-select', 'aria-label': '切换场景',
        onchange: (e) => actions.switchScene(e.target.value),
      }, state.scenes.map((x) => h('option', { value: x.id, selected: x.id === s?.id }, x.title)))
    : null;

  const titles = { inspect: '正文体检', compare: '语言指纹', export: '导出场景稿', settings: '设置' };
  const panelTitles = { rehearsal: '本场检查', inspect: '体检说明', compare: '对比结果', export: '导出说明', settings: '设置说明' };
  el.inspector.querySelector('h2').textContent = panelTitles[v.id];
  mount(el.stageHead,
    h('div', { class: 'head-titles' },
      h('h1', {}, (state.story.parallel ? '平行线 · ' : '') + (v.id === 'rehearsal' ? (s?.title ?? '未命名场景') : titles[v.id])),
      h('div', { class: 'tiny faint' },
        v.id === 'rehearsal' && s
          ? `${s.location} · ${s.time} · 目标：${s.goal}`
          : v.id === 'inspect' ? '粘贴正文，纯本地统计'
          : v.id === 'compare' ? '对比本场角色的说话习惯，找出容易混淆的台词'
          : v.id === 'export' ? '导出可贴进正文的场景稿'
          : '外观、检测参数与世界观管理')),
    h('div', { class: 'head-switch' }, worldBtn, sceneSelect)
  );
}

function render() {
  if (!state) return;
  if (turn && (turn.scope.revision !== state.story.revision || turn.sceneId !== state.scene?.id ||
      JSON.stringify(turn.participants) !== JSON.stringify(state.scene.participants))) {
    turn.controller?.abort();
    turn = null;
    toast('场景已变化，已清除临时演绎');
  }
  reader.stop();
  reader.enter(state.currentWorldId,state.scene?.id,state.story.parallel,state.story.revision);
  analysis = analyze(state);
  const parts = state.scene?.participants ?? [];
  if (!namedSpeaker || !parts.includes(namedSpeaker)) namedSpeaker = parts[0] ?? null;
  state.namedSpeaker = namedSpeaker;
  renderHead();
  renderLibrary();
  router.view().render(ctx());
}

function scheduleRender() {
  if (pendingRender) return;
  pendingRender = true;
  let done = false;
  // 页面不可见时 rAF 不触发，单靠它会导致状态已改而界面不动；定时器兜底
  const run = async () => {
    if (done) return;
    done = true;
    pendingRender = false;
    const version = ++renderVersion;
    const fresh = await loadState();
    if (version !== renderVersion) return;
    state = fresh;
    render();
  };
  requestAnimationFrame(run);
  setTimeout(run, 32);
}

async function loadState() {
  const currentWorldId = await api.getCurrentWorldId();
  const [worlds, library, scene] = await Promise.all([
    api.listWorlds(), api.listCharacters(), api.getScene(),
  ]);
  const [worldEntries, scenes, messages, memory, pending, story] = await Promise.all([
    api.listWorld(currentWorldId), api.listScenes(currentWorldId),
    api.listMessages(scene?.id), api.listMemory(null, currentWorldId), api.listPending(currentWorldId), api.getStory(currentWorldId),
  ]);
  // 恢复的角色以独立副本为边界，避免同名角色干扰原作的语言统计。
  const characters = library.filter(c => currentWorldId.startsWith('copy_')
    ? c.originWorldId === currentWorldId : !c.originWorldId?.startsWith('copy_'));
  messages.push(...eventMessages(story, scene?.id));
  return { worlds, currentWorldId, characters, scene, scenes, worldEntries, messages, memory, pending, story };
}

const panels = [
  { panel: el.library, toggle: el.toggleLibrary, close: document.getElementById('closeLibrary') },
  { panel: el.inspector, toggle: el.toggleInspector, close: document.getElementById('closeInspector') },
];
const shade = document.getElementById('panelShade');
const background = document.querySelectorAll('.rail, .stage, .dock');
let activePanel = null;

function showPanel(next) {
  const previous = activePanel;
  activePanel = next;
  shade.hidden = !next;
  for (const area of background) area.inert = !!next;
  for (const item of panels) {
    const open = item === next;
    item.panel.dataset.open = String(open);
    item.toggle.setAttribute('aria-expanded', String(open));
    item.panel.inert = !open && (!!next || item.toggle.offsetWidth > 0);
  }
  if (next) next.close.focus();
  else if (previous) {
    if (previous.toggle.offsetWidth) previous.toggle.focus();
    else previous.panel.querySelector('input, button:not(.panel-close)')?.focus();
  }
}

function syncResponsive() {
  if (!activePanel || !activePanel.toggle.offsetWidth) showPanel(null);
  router.refreshCapsule();
}

el.charSearch.addEventListener('input', (e) => { searchTerm = e.target.value; renderLibrary(); });
for (const item of panels) {
  item.toggle.addEventListener('click', () => showPanel(item));
  item.close.addEventListener('click', () => showPanel(null));
}
shade.addEventListener('click', () => showPanel(null));
document.addEventListener('keydown', (e) => {
  if (activePanel && e.key === 'Escape' && !e.defaultPrevented && !drawer.isOpen()) showPanel(null);
});
el.openScene.addEventListener('click', (e) => actions.openScene(e.currentTarget));
el.brandBtn.addEventListener('click', (e) => actions.openWorlds(e.currentTarget));
window.addEventListener('resize', syncResponsive);

subscribe(scheduleRender);
subscribeSettings((s) => {
  setThresholds({ separation: s.separation, confidence: s.confidence });
  // 滑杆自己更新读数和主题变量，拖动中替换 DOM 会使它失去焦点。
  if (router.current() === 'settings' && document.activeElement?.matches('input[type=range]')) return;
  render();
});

(async function boot() {
  const backend = await initBackend();
  applySettings();
  setThresholds({ separation: settings().separation, confidence: settings().confidence });
  mount(el.toggleLibrary, icon('menu', 18));
  mount(el.toggleInspector, icon('panel', 15), '检查');
  mount(el.openScene, icon('scene', 15), '场景设置与世界书');
  try {
    state = await loadState();
  } catch (error) {
    const password = h('input',{class:'input',type:'password',autocomplete:'off','aria-label':'服务访问口令'});
    mount(el.stageBody,h('div',{class:'card'},
      h('h2',{},'暂时无法载入项目'),h('p',{},error.message),
      backend.authRequired && h('label',{class:'field'},'服务访问口令',password),
      h('button',{class:'btn',onclick:() => {
        if (backend.authRequired) setToken(password.value.trim());
        location.reload();
      }},'重新载入')));
    return;
  }
  namedSpeaker = state.scene?.participants?.[0] ?? null;
  render();
  syncResponsive();
  router.refreshCapsule();
})();
