import { referencePanel } from '../voice.js';
import { distinct } from '../../core/voice-review.js';
import { h, mount, emptyState } from '../dom.js';
import { FEATURE_ROWS, extractFeatures, hasEnoughSample } from '../../core/fingerprint.js';
import { blindTest, SEPARATION_THRESHOLD, CONFIDENCE_THRESHOLD } from '../../core/distance.js';

const EPS = 0.04;

// 热力分五档，色阶与文字色都交给 CSS 变量，两个主题各有一套：
// 对比越强 = 越危险。用明度差而非色相区分，色弱也能读。
function heatStep(d) {
  const t = Math.max(0, Math.min(1, d / 0.5));
  return 1 + Math.min(4, Math.floor(t * 5));
}

export function renderCompare(ctx) {
  const { analysis, actions, body, foot, inspector } = ctx;
  foot.hidden = true;

  const usable = analysis.usable;
  if (usable.length < 2) {
    mount(body, referencePanel(ctx), emptyState('compare', '本场至少需要两个有足够台词的角色才能比对。先去排练场说几句。',
      '去排练', () => actions.go('rehearsal')));
    mount(inspector, h('div', { class: 'hint-box' }, '样本不足时不出报告，避免给出看似精确实则无意义的数字。'));
    return;
  }

  mount(body,
    referencePanel(ctx),
    h('div', { class: 'compare-summary' },
      h('div', { class: 'tiny' }, `本场 ${usable.length} 人参与对比 · 语言最接近`),
      h('strong', {}, `${analysis.matrix.top[0].a} ↔ ${analysis.matrix.top[0].b}`),
      h('span', {}, `距离 ${analysis.matrix.top[0].d.toFixed(3)}`),
      analysis.matrix.top[0].inseparable ? h('span', { class: 'badge badge-warn' }, '分不开') : null),
    renderFingerprintTable(usable),
    renderMatrix(analysis, usable),
    renderBlindTest(ctx)
  );

  mount(inspector,
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, '易混角色')),
      analysis.matrix.top.map((p, i) => h('div', { class: 'rank-row' },
        h('span', { class: 'rank-no' }, String(i + 1)),
        h('span', { class: 'rank-pair' }, `${p.a} ↔ ${p.b}`),
        p.inseparable ? h('span', { class: 'badge badge-warn' }, '分不开')
          : h('span', { class: 'rank-d tiny muted' }, p.d.toFixed(3))))),
    h('div', { class: 'hint-box' },
      '距离越小，两人的说话习惯越接近。可以先对照两人的句长、语气词和口头禅，再改写一段试试。',
      h('p', {}, `本地统计 · 分离阈值 ${SEPARATION_THRESHOLD}，盲测置信度阈值 ${CONFIDENCE_THRESHOLD}。可在设置中调整。`))
  );
}

function renderFingerprintTable(usable) {
  const rows = [...FEATURE_ROWS];
  const cpKeys = Object.keys(usable[0].features).filter((k) => k.startsWith('cp:'));
  for (const k of cpKeys) rows.push({ key: k, label: `口头禅 ${k.slice(3)}`, format: (f) => f[k].toFixed(2) });

  const head = h('tr', {}, h('th', {}, '特征'), usable.map((f) => h('th', {}, f.name)));

  const body = rows.map((row) => {
    const vals = usable.map((f) => f.features[row.key] ?? 0);
    // 全零行不算重合：没人用这个特征，不构成"人物分不开"的证据
    const used = Math.max(...vals) > EPS;
    const overlaps = vals.map((v, i) => used && vals.some((w, j) => i !== j && Math.abs(v - w) < EPS));
    return h('tr', {},
      h('td', { class: 'muted' }, row.label),
      usable.map((f, i) => h('td', {
        class: overlaps[i] ? 'overlap' : '',
        title: overlaps[i] ? '本场有角色在此项上重合' : '',
      }, row.key === 'avgLen' ? row.format(f.meta) : row.format(f.features))));
  });

  return h('div', { class: 'card' },
    h('div', { class: 'card-title' },
      h('h3', {}, '并排语言指纹'),
      h('span', { class: 'badge badge-wash' }, '青色底纹标出相近值')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' }, h('thead', {}, head), h('tbody', {}, body)))
  );
}

function renderMatrix(analysis, usable) {
  const n = usable.length;
  const collapsed = n > 6;
  const grid = analysis.grid;

  const cells = [];
  cells.push(h('div', { class: 'matrix-head' }, ''));
  for (const c of usable) cells.push(h('div', { class: 'matrix-head' }, c.name));
  usable.forEach((row, i) => {
    cells.push(h('div', { class: 'matrix-head' }, row.name));
    usable.forEach((col, j) => {
      const self = i === j;
      const step = heatStep(grid[i][j]);
      cells.push(h('div', {
        class: 'matrix-cell',
        dataset: { self: String(self) },
        style: self ? {} : { background: `var(--heat-${step})`, color: `var(--heat-${step}-fg)` },
        title: self ? row.name : `${row.name} ↔ ${col.name}：${grid[i][j].toFixed(3)}`,
      }, self ? '—' : grid[i][j].toFixed(3)));
    });
  });

  const matrixEl = h('div', {
    class: 'matrix',
    style: { gridTemplateColumns: `minmax(48px, max-content) repeat(${n}, minmax(52px, 1fr))` },
  }, cells);

  const wrap = h('div', { class: 'matrix-scroll' }, matrixEl);
  if (collapsed) {
    wrap.hidden = true;
  }

  return h('div', { class: 'card' },
    h('div', { class: 'card-title' },
      h('h3', {}, '混淆矩阵'),
      h('span', { class: 'tiny faint' }, '数值越小，角色越相似')),
    h('div', { class: 'stack' },
      collapsed
        ? h('button', { class: 'btn btn-sm', onclick: (e) => { wrap.hidden = !wrap.hidden; e.target.textContent = wrap.hidden ? '展开完整矩阵' : '收起矩阵'; } }, '展开完整矩阵')
        : null,
      wrap
    )
  );
}

function renderBlindTest(ctx) {
  const { state, analysis } = ctx;
  const result = h('div', {});

  const select = h('select', { class: 'select', style: { width: 'auto', minWidth: '120px' }, 'aria-label': '选择要盲测的角色' },
    analysis.usable.map((f) => h('option', { value: f.name }, f.name)));

  function run() {
    const name = select.value;
    const lines = state.messages.filter((m) => m.kind === 'dialogue' && m.speaker === name).slice(-3);
    if (!lines.length) { mount(result, h('div', { class: 'tiny faint' }, '该角色没有台词。')); return; }

    const ids = new Set(lines.map((m) => m.id));
    const probe = extractFeatures(distinct(lines.map((m) => m.content)), analysis.vocab);
    if (!hasEnoughSample(probe.meta)) {
      mount(result, h('div', { class: 'notice' }, '样本不足（少于 2 句或 20 字），不出判断。'));
      return;
    }
    const baselines = analysis.usable.map((f) => {
      const rest = state.messages
        .filter((m) => m.kind === 'dialogue' && m.speaker === f.name && !ids.has(m.id))
        .map((m) => m.content);
      const r = extractFeatures(distinct(rest, lines.map(m => m.content)), analysis.vocab);
      return { id: f.id, name: f.name, features: r.features, enough: hasEnoughSample(r.meta) };
    }).filter((f) => f.enough);

    if (baselines.length < 2 || !baselines.some(b => b.name === name)) {
      mount(result, h('div', { class: 'notice' }, '剔除被测片段后基线样本不足，不出判断。'));
      return;
    }

    const r = blindTest(probe.features, baselines);
    const pct = Math.round(r.confidence * 100);
    const level = r.inseparable ? 'low' : pct > 50 ? 'ok' : 'low';

    mount(result,
      h('div', { class: 'card', style: { marginBottom: '0' } },
        h('div', { class: 'tiny muted', style: { marginBottom: '8px' } }, `遮名片段（最近 ${lines.length} 条台词）`),
        h('div', { class: 'line-dialogue', style: { marginBottom: '12px' } },
          lines.map((l) => h('div', {}, '“' + l.content + '”'))),
        r.inseparable
          ? h('div', { class: 'notice' },
              h('strong', {}, '分不开'),
              h('div', { class: 'tiny', style: { marginTop: '4px' } },
                `${r.reason}。可以补充台词后再试。`))
          : h('div', {},
              h('div', { class: 'row', style: { marginBottom: '6px' } },
                h('span', {}, '程序判断：'),
                h('strong', {}, r.guess.name),
                r.guess.name !== name
                  ? h('span', { class: 'badge badge-bad' }, `判错了，实际是${name}`)
                  : h('span', { class: 'badge badge-check' }, '判对')),
              h('div', { class: 'meter', dataset: { level } }, h('i', { style: { width: `${pct}%` } })),
              h('div', { class: 'tiny faint', style: { marginTop: '4px' } }, `置信度 ${pct}%`)),
        h('div', { class: 'tiny faint', style: { marginTop: '10px' } },
          '基线已剔除被测片段（留一法），否则等于拿自己跟包含自己的样本比。')
      )
    );
  }

  return h('div', { class: 'card' },
    h('div', { class: 'card-title' },
      h('h3', {}, '遮名盲测'),
      h('div', { class: 'row wrap' }, select, h('button', { class: 'btn btn-sm', onclick: run }, '开始盲测'))),
    result
  );
}