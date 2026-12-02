import { h, mount, emptyState } from '../dom.js';
import { FEATURE_ROWS, extractFeatures, hasEnoughSample } from '../../core/fingerprint.js';
import { blindTest, SEPARATION_THRESHOLD, CONFIDENCE_THRESHOLD } from '../../core/distance.js';

const EPS = 0.04;

function heat(d) {
  const t = Math.max(0, Math.min(1, d / 0.5));
  // 图表用固定深色，保证两种主题下白字都可读，且靠明度也能区分
  const stops = [[176, 42, 38], [150, 96, 12], [34, 96, 52]];
  const seg = t < 0.5 ? 0 : 1;
  const k = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
  const a = stops[seg];
  const b = stops[seg + 1];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function renderCompare(ctx) {
  const { state, analysis, actions, body, foot, inspector } = ctx;
  foot.hidden = true;

  const usable = analysis.usable;
  if (usable.length < 2) {
    mount(body, emptyState('compare', '本场至少需要两个有足够台词的角色才能比对。先去排练场说几句。',
      '去排练', () => actions.go('rehearsal')));
    mount(inspector, h('div', { class: 'hint-box' }, '样本不足时不出报告，避免给出看似精确实则无意义的数字。'));
    return;
  }

  mount(body,
    h('div', { class: 'hint-box', style: { marginBottom: '16px' } },
      `纯本地统计，未调用模型。分离阈值 ${SEPARATION_THRESHOLD}、置信度阈值 ${CONFIDENCE_THRESHOLD} 均为经验值，需用真实语料校准。`),
    renderFingerprintTable(usable),
    renderMatrix(analysis, usable),
    renderBlindTest(ctx)
  );

  mount(inspector,
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, '最易混 Top 3')),
      analysis.matrix.top.map((p, i) => h('div', { class: 'rank-row' },
        h('span', { class: 'rank-no' }, String(i + 1)),
        h('span', { class: 'rank-pair' }, `${p.a} ↔ ${p.b}`),
        p.inseparable ? h('span', { class: 'badge badge-warn' }, '分不开')
          : h('span', { class: 'rank-d tiny muted' }, p.d.toFixed(3))))),
    h('div', { class: 'hint-box' },
      '候选角色越多，盲测越不准。距离过近时输出「分不开」，不硬猜一个名字给你。')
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
    const overlapping = used && vals.some((v, i) => vals.some((w, j) => i < j && Math.abs(v - w) < EPS));
    return h('tr', {},
      h('td', { class: 'muted' }, row.label),
      usable.map((f, i) => h('td', {
        class: overlapping ? 'overlap' : '',
        title: overlapping ? '本场有角色在此项上重合' : '',
      }, row.key === 'avgLen' ? row.format(f.meta) : row.format(f.features))));
  });

  return h('div', { class: 'card' },
    h('div', { class: 'card-title' },
      h('h3', {}, '并排语言指纹'),
      h('span', { class: 'badge badge-warn' }, '琥珀 = 有角色重合')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' }, h('thead', {}, head), h('tbody', {}, body)))
  );
}

function renderMatrix(analysis, usable) {
  const n = usable.length;
  const collapsed = n > 6;
  const grid = analysis.grid;

  const cells = [];
  cells.push(h('div', { class: 'matrix-head' }, ''));
  for (const c of usable) cells.push(h('div', { class: 'matrix-head' }, c.name.slice(0, 2)));
  usable.forEach((row, i) => {
    cells.push(h('div', { class: 'matrix-head' }, row.name.slice(0, 2)));
    usable.forEach((col, j) => {
      const self = i === j;
      cells.push(h('div', {
        class: 'matrix-cell',
        dataset: { self: String(self) },
        style: self ? {} : { background: heat(grid[i][j]) },
        title: self ? row.name : `${row.name} ↔ ${col.name}：${grid[i][j].toFixed(3)}`,
      }, self ? '—' : grid[i][j].toFixed(2)));
    });
  });

  const matrixEl = h('div', {
    class: 'matrix',
    style: { gridTemplateColumns: `44px repeat(${n}, minmax(34px, 1fr))`, maxWidth: `${44 + n * 62}px` },
  }, cells);

  const wrap = h('div', {}, matrixEl);
  if (collapsed) {
    wrap.hidden = true;
  }

  return h('div', { class: 'card' },
    h('div', { class: 'card-title' },
      h('h3', {}, '混淆矩阵'),
      h('span', { class: 'tiny faint' }, '朱砂=危险 · 琥珀=可疑 · 竹青=清晰')),
    h('div', { class: 'stack' },
      analysis.matrix.top.map((p, i) => h('div', { class: 'rank-row' },
        h('span', { class: 'rank-no' }, String(i + 1)),
        h('span', { class: 'rank-pair' }, `${p.a} ↔ ${p.b}`),
        p.inseparable
          ? h('span', { class: 'badge badge-warn' }, '分不开')
          : h('span', { class: 'rank-d tiny muted' }, p.d.toFixed(3)))),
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
    const probe = extractFeatures(lines.map((m) => m.content), analysis.vocab);
    if (!hasEnoughSample(probe.meta)) {
      mount(result, h('div', { class: 'notice' }, '样本不足（少于 2 句或 20 字），不出判断。'));
      return;
    }
    const baselines = analysis.usable.map((f) => {
      const rest = state.messages
        .filter((m) => m.kind === 'dialogue' && m.speaker === f.name && !ids.has(m.id))
        .map((m) => m.content);
      const r = extractFeatures(rest, analysis.vocab);
      return { id: f.id, name: f.name, features: r.features, enough: hasEnoughSample(r.meta) };
    }).filter((f) => f.enough);

    if (baselines.length < 2) {
      mount(result, h('div', { class: 'notice' }, '剔除被测片段后基线样本不足，不出判断。'));
      return;
    }

    const r = blindTest(probe.features, baselines);
    const pct = Math.round(r.confidence * 100);
    const level = r.inseparable ? 'low' : pct > 50 ? 'ok' : 'low';

    mount(result,
      h('div', { class: 'card', style: { marginBottom: '0' } },
        h('div', { class: 'tiny muted', style: { marginBottom: '8px' } }, '遮名片段（连续 3 句）'),
        h('div', { class: 'line-dialogue', style: { marginBottom: '12px' } },
          lines.map((l) => h('div', {}, '“' + l.content + '”'))),
        r.inseparable
          ? h('div', { class: 'notice' },
              h('strong', {}, '分不开'),
              h('div', { class: 'tiny', style: { marginTop: '4px' } },
                `${r.reason}。这两个人物还没写出区别——这本身就是结论，不是失败。`))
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
      h('div', { class: 'row' }, select, h('button', { class: 'btn btn-sm', onclick: run }, '抽一段'))),
    result
  );
}