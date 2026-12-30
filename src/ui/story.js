import { h, mount } from './dom.js';

const button = (label, onclick) => h('button', { class: 'btn btn-sm', onclick }, label);
const words = e => e.rows.map(m => m.kind === 'action' ? '（'+m.content+'）' : m.content).join('');
const bar = (...items) => h('div', { class: 'row wrap', style: { marginBlock: '10px' } }, items);
const note = text => h('p', { class: 'tiny muted' }, text);
const head = (title, actions) => h('div', { class: 'drawer-head' },
  h('h2', { class: 'grow' }, title), button('关闭', actions.closeDrawer));

export function reviewPanel(panel, { state, analysis, actions }, turn) {
  const cast = analysis.inScene;
  const actor = turn.target.id;
  const seen = new Set(turn.review.witnesses ?? state.scene.participants);
  const sources = state.story.events.filter(e => e.witnesses.includes(actor));
  const source = h('select', { class: 'select', 'aria-label': '转告来源' },
    h('option', { value: '' }, '亲历 · 新事件'),
    sources.slice().reverse().map(e => h('option', { value: e.id, selected: turn.review.source === e.id },
      e.title + ' · ' + e.speaker + '：' + words(e).slice(0, 40))));
  const fields = [];
  const changes = h('div', {});
  const add = (initial = {}) => {
    const choose = (label, selected, goal) => h('select', { class: 'select', 'aria-label': label },
      goal && h('option', { value: '' }, '本人后续目标'),
      cast.map(c => h('option', { value: c.id, selected: c.id === selected }, c.name)));
    const owner = choose('谁发生变化', initial.owner ?? actor);
    const target = choose('关系对象或目标', initial.target, true);
    const value = h('input', { class: 'input', 'aria-label': '变化内容', value: initial.value ?? '',
      placeholder: '例如：信任其判断，但仍隐瞒身世' });
    fields.push({ owner, target, value });
    changes.append(h('div', { class: 'card' }, bar(owner, '→', target), value));
  };
  for (const v of turn.review.effects ?? []) add(v);
  function save() {
    const effects = [];
    for (const row of fields) {
      const owner = row.owner.value, target = row.target.value || null, value = row.value.value.trim();
      if (!value) continue;
      if (!seen.has(owner) || (target && !seen.has(target)) || owner === target)
        return actions.notify('请选择知情人，关系双方须不同');
      effects.push({ owner, target, value });
    }
    turn.review = { witnesses: [...seen], effects, source: source.value || null };
    actions.closeDrawer();
  }
  mount(panel, head('见闻与后果 · 待采纳', actions), h('div', { class: 'drawer-body' },
    h('h3', {}, '谁听见或看见了这一步？'),
    bar(cast.map(c => h('label', { class: 'switch' },
      h('input', { type: 'checkbox', checked: seen.has(c.id), disabled: c.id === actor,
        onchange: e => e.target.checked ? seen.add(c.id) : seen.delete(c.id) }), c.name))),
    note('仅勾选者会记得这句话。转告只传达草稿写出的内容，不传递原文。'), source,
    h('h3', {}, '关系与后续目标'), note('每条变化只影响左侧人物，以本事件为依据。空白项不保存。'),
    changes, bar(button('添加变化', () => add()), button('保存到草稿', save))));
}

export function storyPanel(panel, { state, actions }) {
  const { story, characters, scene } = state;
  const name = id => characters.find(c => c.id === id)?.name ?? '已移除角色';
  const op = (label, kind, before) => button(label, () => actions.changeStory(kind, before));
  const verbs = { accept:'采纳事件', fork:'分叉', promote:'采纳分支', undo:'回退', discard:'弃用分支' };
  mount(panel, head(story.parallel ? '平行线 · 尚未纳入正史' : '正史 · 事件与分支', actions),
    h('div', { class: 'drawer-body' },
      note('按采纳顺序跨场景延续。分叉会从指定事件之前重演，采纳分支会替换其后的全部正史，可回退。'),
      bar(story.parallel ? [op('采纳为正史','promote'), op('弃用分支','discard')] : op('从当前另演','fork'),
        story.canUndo && op('回退上一步','undo')),
      story.events.length === 0 && note('采纳演绎草稿或发送作者台词后，事件将在这里出现。'),
      story.events.slice().reverse().map(e => h('div', { class: 'card' },
        note(e.title + ' · ' + e.id + ' · ' + new Date(e.at).toLocaleString()),
        h('strong', {}, e.speaker + '：' + words(e)),
        note('见闻：' + (e.witnesses.map(name).join('、') || '无') + (e.source ? ' · 转告自 ' + e.source : '')),
        e.effects.map(v => h('p', {}, name(v.owner) + (v.target ? ' → '+name(v.target) : ' · 后续目标') + '：' + v.value)),
        !story.parallel && e.sceneId === scene.id && op('从这句前另演','fork',e.id))),
      h('details', {}, h('summary', {}, '最近操作记录'),
        story.log.slice().reverse().map(item => note(new Date(item.at).toLocaleString() + ' · ' +
          (item.parallel ? '平行线 ' : '正史 ') + verbs[item.op] + ' ' + (item.old || '起点') + ' → ' + (item.new || '起点'))))));
}
