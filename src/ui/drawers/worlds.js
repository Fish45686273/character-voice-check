import { h, mount } from '../dom.js';
import { icon } from '../icons.js';

// 书架：世界观就是书。切换与新建都在这里，「检」标识和顶部书名都通向这里。
export function renderWorldsDrawer(panel, ctx) {
  const { state, actions } = ctx;
  const bodyHost = h('div', { class: 'drawer-body' });

  const nameInput = h('input', { class: 'input', placeholder: '新书名，例如「山海拾遗」', 'aria-label': '新世界观名称' });
  const summaryInput = h('input', { class: 'input', placeholder: '一句话设定（可留空）', 'aria-label': '新世界观简介' });

  function paint() {
    const rows = state.worlds.map((w) => {
      const scenes = state.scenes.filter((s) => s.worldId === w.id).length;
      const born = state.characters.filter((c) => c.originWorldId === w.id).length;
      const current = w.id === state.currentWorldId;
      return h('div', { class: 'book-row', dataset: { current: String(current) } },
        h('button', {
          class: 'book-open',
          onclick: async () => { await actions.switchWorld(w.id); actions.closeDrawer(); },
        },
          h('span', { class: 'book-spine', dataset: { current: String(current) } }),
          h('span', { class: 'book-meta' },
            h('strong', {}, `《${w.name}》`),
            h('span', { class: 'tiny faint' }, w.summary || '（无简介）'),
            h('span', { class: 'tiny faint' }, `${scenes} 个场景 · ${born} 个出身角色`)),
          current ? h('span', { class: 'badge badge-check' }, '在读') : h('span', { class: 'badge' }, '切换')
        ),
        h('div', { class: 'book-tools' },
          h('input', {
            class: 'input', value: w.name, 'aria-label': `重命名 ${w.name}`,
            onchange: (e) => actions.saveWorld({ id: w.id, name: e.target.value.trim() || w.name }),
          }),
          h('button', { class: 'btn btn-sm', onclick: () => actions.deleteWorld(w.id) }, '删除'))
      );
    });

    mount(bodyHost,
      h('div', { class: 'hint-box', style: { marginBottom: '14px' } },
        '一本书就是一个世界观：世界书、场景、记忆都归它。角色卡全局共享，可以调进任何一本书，只带人物本体，世界约束按书单独配。'),
      rows,
      h('div', { class: 'zone-head' }, h('h3', {}, '新建一本书'), icon('plus', 15)),
      h('div', { class: 'field' }, h('span', {}, '书名'), nameInput),
      h('div', { class: 'field' }, h('span', {}, '简介'), summaryInput),
      h('button', {
        class: 'btn btn-primary',
        onclick: async () => {
          const name = nameInput.value.trim();
          if (state.story.parallel) return actions.notify("请先退出平行线再新建世界");
          if (!name) { actions.reportError(new Error('书名不能为空')); return; }
          if (state.worlds.some((w) => w.name === name)) { actions.reportError(new Error('已有同名世界观')); return; }
          const created = await actions.saveWorld({ name, summary: summaryInput.value.trim() });
          await actions.switchWorld(created.id);
          actions.closeDrawer();
          actions.notify(`《${name}》已创建，并附一个空场景`);
        },
      }, icon('plus', 15), '创建并切过去'),
      h('div', { class: 'tiny faint', style: { marginTop: '10px' } },
        '删除书会一并删掉它的世界书、场景、对话与记忆；角色卡保留，只解除绑定。')
    );
  }

  mount(panel,
    h('div', { class: 'drawer-head' },
      h('h2', { class: 'grow' }, '书架'),
      h('span', { class: 'badge badge-info' }, `${state.worlds.length} 本`),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => actions.closeDrawer() }, '关闭')),
    bodyHost
  );

  paint();
}