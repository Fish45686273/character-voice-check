import { h, mount } from '../dom.js';
import { createCapsule } from '../motion/capsule.js';
import { isCrossWorld } from '../../core/card.js';

const MAX_ONSTAGE = 10;

export function renderSceneDrawer(panel, ctx) {
  const { state, actions } = ctx;
  const draft = JSON.parse(JSON.stringify(state.scene));
  draft.goals ??= {};
  const world = JSON.parse(JSON.stringify(state.worldEntries));

  const bodyHost = h('div', { class: 'drawer-body' });
  const tabsHost = h('div', { class: 'tabs' });
  const capsuleEl = h('div', { class: 'tab-capsule' });
  tabsHost.append(capsuleEl);
  const capsule = createCapsule(capsuleEl, tabsHost);

  let active = 'scene';
  const tabBtns = {};
  for (const [key, label] of [['scene', '场景信息'], ['world', '世界设定']]) {
    const btn = h('button', {
      class: 'tab', role: 'tab', 'aria-selected': String(key === active),
      onclick: () => { active = key; sync(); },
    }, label);
    tabBtns[key] = btn;
    tabsHost.append(btn);
  }

  function sync() {
    for (const [k, b] of Object.entries(tabBtns)) b.setAttribute('aria-selected', String(k === active));
    capsule.place(tabBtns[active]);
    mount(bodyHost, active === 'scene' ? sceneTab() : worldTab());
  }

  function field(label, key) {
    return h('label', { class: 'field' }, h('span', {}, label),
      h('input', { class: 'input', value: draft[key] ?? '', oninput: (e) => { draft[key] = e.target.value; } }));
  }

  function sceneTab() {
    const count = h('span', { class: 'tiny faint' }, `本场 ${draft.participants.length} / ${MAX_ONSTAGE}`);
    const rows = state.characters.map((c) => {
      const on = draft.participants.includes(c.id);
      return h('label', { class: 'switch' },
        h('input', {
          type: 'checkbox', checked: on,
          onchange: (e) => {
            if (e.target.checked) {
              if (draft.participants.length >= MAX_ONSTAGE) {
                e.target.checked = false;
                actions.reportError(new Error(`一场最多 ${MAX_ONSTAGE} 人。人越多，盲测越不准。`));
                return;
              }
              draft.participants.push(c.id);
            } else {
              draft.participants = draft.participants.filter((p) => p !== c.id);
            }
            sync();
          },
        }),
        h('span', { class: 'grow' }, c.name),
        isCrossWorld(c, state.currentWorldId)
          ? h('span', { class: 'badge badge-warn' }, `跨 · ${actions.worldName(c.originWorldId)}`)
          : h('span', { class: 'tiny faint' }, c.identity ?? ''));
    });

    return h('div', {},
      h('button', { class: 'btn btn-sm', onclick: async () => {
        await actions.createScene(); actions.closeDrawer();
      } }, '新建空白场景（不保存当前修改）'),
      field('标题', 'title'), field('地点', 'location'), field('时间', 'time'), field('剧情目标（公开）', 'goal'),
      field('场景边界（公开）', 'boundary'),
      h('div', { class: 'tiny faint' }, '场景与世界书对全员公开。秘密请写进知情人的个人记忆。'),
      state.characters.filter(c => draft.participants.includes(c.id)).map(c =>
        h('label', { class: 'field' }, c.name + ' · 短期目标（仅本人）',
          h('input', { class: 'input', value: draft.goals[c.id] ?? '',
            oninput: e => { draft.goals[c.id] = e.target.value; } }))),
      h('label', { class: 'field' }, h('span', {}, '你扮演'),
        h('select', { class: 'select', onchange: (e) => { draft.authorAs = e.target.value; } },
          h('option', { value: '' }, '作者本人'), state.characters.map((c) => h('option', { value: c.id, selected: c.id === draft.authorAs }, c.name)))),
      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '本场在场'), count),
        rows,
        h('div', { class: 'tiny faint', style: { marginTop: '8px' } },
          '角色库数量不限，但区分度只算同场角色——不同框的人说话像不像，读者不会混。'))
    );
  }

  function worldTab() {
    const rows = world.map((w, i) => h('div', { class: 'card' },
      h('div', { class: 'card-title' },
        h('h3', {}, `条目 ${i + 1}`),
        h('div', { class: 'row' },
          h('label', { class: 'switch' },
            h('input', { type: 'checkbox', checked: w.alwaysOn, onchange: (e) => { w.alwaysOn = e.target.checked; } }),
            h('span', { class: 'tiny' }, '常驻')),
          h('button', { class: 'btn btn-sm', onclick: () => { world.splice(i, 1); sync(); } }, '删除'))),
      h('label', { class: 'field' }, h('span', {}, '触发关键词（逗号分隔）'),
        h('input', { class: 'input', value: w.keywords.join('，'), oninput: (e) => { w.keywords = e.target.value.split(/[，,]/).map((s) => s.trim()).filter(Boolean); } })),
      h('label', { class: 'field' }, h('span', {}, '内容'),
        h('textarea', { class: 'textarea', oninput: (e) => { w.content = e.target.value; } }, w.content))));

    return h('div', {},
      h('div', { class: 'hint-box', style: { marginBottom: '14px' } },
        `世界书属于《${actions.worldName(state.currentWorldId)}》，切换世界观后这里换成另一套，两本小说的设定不会串。常驻条目每轮都进上下文；非常驻条目只在最近对话命中关键词时进入。`),
      rows.length ? rows : h('div', { class: 'tiny faint' }, '还没有世界设定条目。'),
      h('button', {
        class: 'btn btn-sm', style: { marginTop: '10px' },
        onclick: () => { world.push({ id: 'w' + Math.random().toString(36).slice(2, 8), keywords: [], content: '', alwaysOn: false }); sync(); },
      }, '新增条目')
    );
  }

  mount(panel,
    h('div', { class: 'drawer-head' },
      h('h2', { class: 'grow' }, `场景设置 · 《${actions.worldName(state.currentWorldId)}》`),
      tabsHost,
      h('button', {
        class: 'btn btn-primary btn-sm',
        onclick: async () => { await actions.saveScene(draft, world); actions.closeDrawer(); actions.notify('场景已保存'); },
      }, '保存'),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => actions.closeDrawer() }, '关闭')),
    bodyHost
  );

  sync();
}