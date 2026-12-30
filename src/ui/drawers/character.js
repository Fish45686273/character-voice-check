import { h, mount } from '../dom.js';
import { icon } from '../icons.js';
import { createCapsule } from '../motion/capsule.js';
import { isCrossWorld, needsWorldRules } from '../../core/card.js';

function chipEditor(label, list, onChange, badge) {
  const chips = h('div', { class: 'chips' });
  const input = h('input', { class: 'input', placeholder: '输入后回车添加', style: { flex: '1', minWidth: '120px' } });

  function paint() {
    mount(chips, list.length
      ? list.map((w, i) => h('span', { class: 'chip' }, w,
          h('button', { 'aria-label': `删除 ${w}`, onclick: () => { list.splice(i, 1); paint(); onChange(); } }, '×')))
      : h('span', { class: 'tiny faint' }, '（空）'));
  }

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = input.value.trim();
    if (!v || list.includes(v)) return;
    list.push(v);
    input.value = '';
    paint();
    onChange();
  });

  paint();
  return h('div', { class: 'field' },
    h('span', {}, label, badge ? h('span', { class: 'badge badge-check', style: { marginLeft: '6px' } }, badge) : null),
    chips,
    h('div', { class: 'row', style: { marginTop: '6px' } }, input));
}

export function renderCharacterDrawer(panel, ctx, characterId) {
  const { state, actions } = ctx;
  const wid = state.currentWorldId;
  const existing = state.characters.find((c) => c.id === characterId);
  const char = existing ?? {
    id: null, name: '', tint: 'indigo', originWorldId: wid,
    identity: '', personality: '', speech_style: '',
    card: { self_reference: { allow: [], deny: [] }, catchphrase: [], register_deny: [], max_sentence_len: 40 },
    worldRules: {},
  };

  const draft = JSON.parse(JSON.stringify(char));
  draft.card = draft.card || {};
  draft.card.self_reference = draft.card.self_reference || { allow: [], deny: [] };
  draft.worldRules = draft.worldRules || {};
  const rules = draft.worldRules[wid] ||= { address: {}, knowledge_deny: [], knowledge_notes: '' };
  rules.address ||= {};
  rules.knowledge_deny ||= [];

  let dirty = false;
  const touch = () => { dirty = true; };

  const bodyHost = h('div', { class: 'drawer-body' });
  const tabsHost = h('div', { class: 'tabs' });
  const capsuleEl = h('div', { class: 'tab-capsule' });
  tabsHost.append(capsuleEl);
  const capsule = createCapsule(capsuleEl, tabsHost);

  let active = 'card';
  const tabBtns = {};
  for (const [key, label] of [['card', '设定（尺子）'], ['memory', '记忆（经历）']]) {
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
    mount(bodyHost, active === 'card' ? cardTab() : memoryTab());
  }

  function textField(label, key, hint) {
    return h('label', { class: 'field' },
      h('span', {}, label, hint ? h('span', { class: 'badge', style: { marginLeft: '6px' } }, hint) : null),
      h('input', { class: 'input', value: draft[key] ?? '', oninput: (e) => { draft[key] = e.target.value; touch(); } }));
  }

  function cardTab() {
    const c = draft.card;
    const cross = isCrossWorld(draft, wid);

    const addressBlocks = Object.entries(rules.address).map(([target, entry]) => h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, `对 ${target} 的称呼`),
        h('button', { class: 'btn btn-sm', onclick: () => { delete rules.address[target]; touch(); sync(); } }, '移除')),
      chipEditor('允许', entry.allow ||= [], touch, '程序可查'),
      chipEditor('禁止', entry.deny ||= [], touch, '程序可查')));

    const targetInput = h('input', { class: 'input', placeholder: '角色名，回车添加称呼规则' });
    targetInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = targetInput.value.trim();
      if (!v || rules.address[v]) return;
      rules.address[v] = { allow: [], deny: [] };
      touch();
      sync();
    });

    return h('div', {},
      h('div', { class: 'hint-box', style: { marginBottom: '14px' } },
        '设定是检查的尺子，经历不得修改它。人物本体跨世界观通用；世界约束只在它所属的世界观里生效。'),

      h('label', { class: 'field' },
        h('span', {}, '出身世界观'),
        h('select', {
          class: 'select',
          onchange: (e) => { draft.originWorldId = e.target.value; touch(); sync(); },
        }, state.worlds.map((w) => h('option', { value: w.id, selected: w.id === draft.originWorldId }, `《${w.name}》`)))),

      textField('姓名', 'name'),
      h('label', { class: 'field' }, '参考台词（仅本世界，每行一条，不写人名标签）',
        h('textarea', { class: 'textarea', rows: 4, 'aria-label': '参考台词',
          oninput: e => { rules.references = e.target.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean); touch(); }
        }, (rules.references ?? []).join('\n'))),
      textField('身份', 'identity', '仅进提示词'),
      textField('性格', 'personality', '仅进提示词'),
      textField('说话风格', 'speech_style', '仅进提示词'),

      h('div', { class: 'zone-head' },
        h('h3', {}, '人物本体'),
        h('span', { class: 'badge badge-info' }, '跨世界观通用')),
      chipEditor('自称 · 允许', c.self_reference.allow, touch, '程序可查'),
      chipEditor('自称 · 禁止', c.self_reference.deny, touch, '程序可查'),
      chipEditor('口头禅', c.catchphrase ||= [], touch, '弱提示'),
      chipEditor('禁用书面语', c.register_deny ||= [], touch, '程序可查'),
      h('label', { class: 'field' },
        h('span', {}, '最长句长（字）', h('span', { class: 'badge badge-check', style: { marginLeft: '6px' } }, '程序可查')),
        h('input', {
          class: 'input', type: 'number', min: '0', value: String(c.max_sentence_len ?? 0),
          oninput: (e) => { c.max_sentence_len = Number(e.target.value) || 0; touch(); },
        })),

      h('div', { class: 'zone-head' },
        h('h3', {}, `世界约束 · 《${actions.worldName(wid)}》`),
        h('span', { class: 'badge badge-warn' }, '仅本世界观')),

      cross
        ? h('div', { class: 'notice' },
            `这是跨世界观调用：${draft.name || '该角色'}出身《${actions.worldName(draft.originWorldId)}》。`,
            h('div', { class: 'tiny', style: { marginTop: '4px' } },
              needsWorldRules(draft, wid)
                ? '本体已带过来，本世界的知识边界与称呼表还是空的——请单独配置，否则会漏检。'
                : '本体已带过来，下面是为这个世界单独配的约束。'))
        : null,

      chipEditor('知识边界 · 禁用名词', rules.knowledge_deny, touch, '程序可查'),
      h('label', { class: 'field' },
        h('span', {}, '知识边界说明', h('span', { class: 'badge', style: { marginLeft: '6px' } }, '仅进提示词')),
        h('input', { class: 'input', value: rules.knowledge_notes ?? '', oninput: (e) => { rules.knowledge_notes = e.target.value; touch(); } })),
      h('h3', { style: { margin: '14px 0 10px' } }, '称呼规则'),
      addressBlocks,
      targetInput
    );
  }

  function memoryTab() {
    const items = state.memory.filter((m) => m.characterId === characterId);
    const kindSel = h('select', { class: 'select' },
      ['fact', 'relation', 'promise', 'secret'].map((k) => h('option', { value: k }, k)));
    const visSel = h('select', { class: 'select' },
      h('option', { value: 'public' }, '公开'), h('option', { value: 'private' }, '私有'));
    const subj = h('input', { class: 'input', placeholder: '对象' });
    const content = h('input', { class: 'input', placeholder: '记忆内容' });

    return h('div', {},
      h('div', { class: 'hint-box', style: { marginBottom: '14px' } },
        `记忆按世界观隔离，这里只显示《${actions.worldName(wid)}》里的经历。角色卡通用，记忆不通用——剧情属于某一本。`),
      items.length ? items.map((m) => h('div', { class: 'mem-row', dataset: { private: String(m.visibility === 'private') } },
        h('div', { class: 'mem-body' },
          h('div', { class: 'row wrap', style: { marginBottom: '3px' } },
            h('span', { class: 'badge' }, m.kind),
            h('span', { class: 'tiny muted' }, m.subject),
            m.visibility === 'private' ? h('span', { class: 'badge badge-warn' }, icon('lock', 12), '私有') : null),
          h('div', {}, m.content),
          h('div', { class: 'tiny faint' }, `来源场景 ${m.sourceSceneId ?? '—'}`)),
        h('button', { class: 'btn btn-sm', onclick: () => actions.deleteMemory(m.id, sync) }, '删除')))
        : h('div', { class: 'tiny faint', style: { marginBottom: '14px' } }, '这个角色在本世界观还没有记忆条目。'),
      h('h3', { style: { margin: '16px 0 10px' } }, '手动添加'),
      h('div', { class: 'row wrap', style: { marginBottom: '8px' } }, kindSel, visSel, subj),
      content,
      h('button', {
        class: 'btn btn-primary btn-sm', style: { marginTop: '10px' },
        onclick: () => {
          if (!content.value.trim()) { actions.reportError(new Error('记忆内容不能为空')); return; }
          actions.addMemory({
            characterId, worldId: wid, kind: kindSel.value, subject: subj.value.trim() || '—',
            content: content.value.trim(), visibility: visSel.value, sourceSceneId: state.scene?.id,
          }, sync);
        },
      }, '添加记忆')
    );
  }

  mount(panel,
    h('div', { class: 'drawer-head' },
      h('h2', { class: 'grow' }, draft.name || '新角色'),
      tabsHost,
      h('button', {
        class: 'btn btn-primary btn-sm',
        onclick: async () => {
          if (!draft.name?.trim()) { actions.reportError(new Error('姓名不能为空')); return; }
          draft.name = draft.name.trim();
          await actions.saveCharacter(draft);
          actions.closeDrawer();
          actions.notify(dirty || !existing ? '已保存' : '无改动');
        },
      }, '保存'),
      existing ? h('button', {
        class: 'btn btn-ghost btn-sm', title: '导出为 JSON，可分享给别人',
        onclick: () => actions.exportCharacter(draft),
      }, '导出') : null,
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => actions.closeDrawer() }, '关闭')),
    bodyHost
  );

  sync();
}