import { h, mount } from '../dom.js';
import { renderProse } from '../../core/render.js';

const opts = { includeAction: true, includeNarration: true };

export function renderExport(ctx) {
  const { state, analysis, actions, body, foot, inspector } = ctx;
  foot.hidden = true;

  const preview = h('pre', { class: 'manuscript' });
  const excluded = state.messages.filter((m) => analysis.checks.get(m.id)?.censor?.suspected);
  const usable = state.messages.filter((m) => !analysis.checks.get(m.id)?.censor?.suspected);

  function paint() {
    const md = renderProse(usable, opts);
    preview.textContent = md;
    return md;
  }

  const copyBtn = h('button', {
    class: 'btn btn-primary',
    onclick: async () => {
      const md = paint();
      try {
        await navigator.clipboard.writeText(md);
      } catch {
        const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, md);
        document.body.append(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      copyBtn.textContent = '已复制';
      setTimeout(() => { copyBtn.textContent = '复制 Markdown'; }, 1600);
    },
  }, '复制 Markdown');

  const downloadBtn = h('button', {
    class: 'btn',
    onclick: () => {
      const md = paint();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: `${state.scene.title || '场景'}.md` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      actions.notify('已下载 Markdown');
    },
  }, '下载 .md');

  mount(body,
    h('div', { class: 'export-split' },
      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '导出选项')),
        h('label', { class: 'switch' },
          h('input', { type: 'checkbox', checked: opts.includeAction, onchange: (e) => { opts.includeAction = e.target.checked; paint(); } }),
          h('span', {}, '含动作描写')),
        h('label', { class: 'switch' },
          h('input', { type: 'checkbox', checked: opts.includeNarration, onchange: (e) => { opts.includeNarration = e.target.checked; paint(); } }),
          h('span', {}, '含旁白')),
        h('div', { class: 'stack', style: { marginTop: '14px' } }, copyBtn, downloadBtn),
        h('div', { class: 'tiny faint', style: { marginTop: '12px' } },
          '检查标记不进导出稿。导出的是能贴进正文的场景，不是聊天记录。'),
        excluded.length
          ? h('div', { class: 'notice' }, `已排除 ${excluded.length} 条疑似被审查拦截的内容，它们不是台词，不该进稿子。`)
          : null),
      preview
    )
  );

  paint();

  mount(inspector, h('div', { class: 'hint-box' },
    '动作行转成叙述句，台词加引号，说话人名前置。这份 Markdown 可以直接贴进你的小说。'));
}