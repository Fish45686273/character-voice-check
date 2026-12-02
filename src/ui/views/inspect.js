import { h, mount, emptyState } from '../dom.js';
import { parseProse, PARSE_PATTERNS } from '../../core/parse.js';
import { extractFeatures, hasEnoughSample } from '../../core/fingerprint.js';
import { blindTest } from '../../core/distance.js';
import { inspectText } from '../analysis.js';

const local = { text: '', assigned: [], unassigned: [], report: null };

const SAMPLE = `陈九道：“小子，这趟镖老子不接。”
陈九道：“他娘的，雨还没停，路子就断了。”
陈九道：“老子跑了二十年北路，怕过谁？”
“你当真不接？”林小满说。
“三成已经付了。”林小满说。
“你们都不接，我怎么交代？”林小满说。
赵铁头：小子，这镖老子也不接。
赵铁头：他娘的，雨太大，走不得。
赵铁头：老子跑了十几年北路，怕过谁？
苏婉道：“小女子以为，倘若此刻贸然北上，岂非自陷险境。”
苏婉道：“敢问公子，可曾想过家中双亲。”
苏婉道：“此事关系重大，还望公子三思而后行。”
雨还没停，院子里积了水。`;

export function renderInspect(ctx) {
  const { state, actions, body, foot, inspector } = ctx;
  foot.hidden = true;

  const names = state.characters.map((c) => c.name);
  const ta = h('textarea', {
    class: 'textarea', rows: '12', style: { minHeight: '240px' },
    placeholder: '把你已经写好的正文贴进来。',
    'aria-label': '待体检正文',
  }, local.text);
  ta.value = local.text;

  const reportHost = h('div', {});

  function run() {
    local.text = ta.value;
    const { assigned, unassigned } = parseProse(local.text, names);
    local.assigned = assigned;
    local.unassigned = unassigned.map((u) => ({ ...u, speaker: '' }));
    local.report = null;
    paint();
  }

  function compute() {
    const extra = local.unassigned.filter((u) => u.speaker).map((u) => ({ speaker: u.speaker, dialogue: u.text }));
    const all = [...local.assigned, ...extra];
    if (all.length < 2) { actions.reportError(new Error('至少需要两句已归属台词')); return; }
    local.report = { lines: all, ...inspectText(all, state.characters, state.currentWorldId) };
    paint();
  }

  function paint() {
    mount(reportHost,
      local.assigned.length || local.unassigned.length
        ? renderResults()
        : emptyState('inspect', '贴一段正文，点开始体检。不需要配置任何东西。', null, null));
  }

  function renderResults() {
    const pendingRows = local.unassigned.map((u, i) => h('div', { class: 'unassigned-row' },
      h('span', { class: 'txt' }, u.text),
      h('select', {
        class: 'select', 'aria-label': '指派说话人',
        onchange: (e) => { local.unassigned[i].speaker = e.target.value; },
      },
        h('option', { value: '' }, '指派说话人'),
        names.map((n) => h('option', { value: n, selected: u.speaker === n }, n)))));

    return h('div', { class: 'stack' },
      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, `已识别 ${local.assigned.length} 句`)),
        local.assigned.length
          ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
              h('thead', {}, h('tr', {}, h('th', {}, '说话人'), h('th', {}, '台词'))),
              h('tbody', {}, local.assigned.map((a) => h('tr', {}, h('td', {}, a.speaker), h('td', {}, a.dialogue))))))
          : h('div', { class: 'tiny faint' }, '没有识别出带明确标记的台词。')),
      local.unassigned.length
        ? h('div', { class: 'card' },
            h('div', { class: 'card-title' },
              h('h3', {}, `待归属 ${local.unassigned.length} 句`),
              h('span', { class: 'badge badge-warn' }, '需你指派')),
            pendingRows)
        : null,
      h('button', { class: 'btn btn-primary', onclick: compute }, '生成区分度报告'),
      local.report ? renderReport(local.report) : null
    );
  }

  mount(body,
    h('div', { class: 'inspect-grid' },
      h('div', { class: 'stack' },
        h('div', { class: 'card' },
          h('div', { class: 'card-title' },
            h('h3', {}, '粘贴正文'),
            h('button', { class: 'btn btn-sm', onclick: () => { ta.value = SAMPLE; local.text = SAMPLE; } }, '填入示例')),
          ta,
          h('div', { class: 'row', style: { marginTop: '10px' } },
            h('button', { class: 'btn btn-primary', onclick: run }, '开始体检'),
            h('span', { class: 'badge badge-check' }, '本次未调用模型，纯本地统计'))),
        h('div', { class: 'hint-box' },
          h('div', {}, '只识别三种明确标记：'),
          h('div', { class: 'tiny', style: { marginTop: '4px' } }, PARSE_PATTERNS.join('　｜　')),
          h('div', { style: { marginTop: '6px' } },
            '中文正文的说话人归属没有可靠的通用解法。其余片段一律不猜，交你指派——指派错了，报告就是错的。')
        )),
      reportHost
    )
  );

  paint();

  mount(inspector, h('div', { class: 'hint-box' },
    `体检页不需要模型，指纹从你贴进来的文字里现算。世界约束按《${actions.worldName(state.currentWorldId)}》解析；换世界观请从顶部切换。`));
}

function renderReport(rep) {
  const usable = rep.usable;
  if (usable.length < 2) {
    return h('div', { class: 'notice' }, '有足够台词的角色不足两个，出不了区分度报告。每个角色至少 2 句、20 字。');
  }

  const mean = rep.matrix.pairs.reduce((s, p) => s + p.d, 0) / rep.matrix.pairs.length;
  const score = Math.round(Math.max(0, Math.min(1, mean / 0.5)) * 100);

  const attributions = rep.lines.map((line, i) => {
    const prior = rep.lines.slice(0, i + 1).filter((l) => l.speaker === line.speaker).slice(-3);
    const probe = extractFeatures(prior.map((l) => l.dialogue), rep.vocab);
    if (!hasEnoughSample(probe.meta)) return { line, status: 'few' };
    const set = new Set(prior);
    const baselines = usable.map((f) => {
      const rest = rep.lines.filter((l) => l.speaker === f.name && !set.has(l)).map((l) => l.dialogue);
      const r = extractFeatures(rest, rep.vocab);
      return { id: f.id, name: f.name, features: r.features, enough: hasEnoughSample(r.meta) };
    }).filter((f) => f.enough);
    if (baselines.length < 2) return { line, status: 'few' };
    const r = blindTest(probe.features, baselines);
    return { line, status: 'ok', r };
  });

  return h('div', { class: 'stack' },
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, '区分度评分')),
      h('div', { class: 'score' }, String(score), h('span', { class: 'tiny muted' }, '/ 100')),
      h('div', { class: 'tiny faint' }, '算法：本场两两指纹距离均值 ÷ 0.5 × 100。越高越分得开，不是文学质量分。')),
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, '最易混')),
      rep.matrix.top.map((p, i) => h('div', { class: 'rank-row' },
        h('span', { class: 'rank-no' }, String(i + 1)),
        h('span', { class: 'rank-pair' }, `${p.a} ↔ ${p.b}`),
        p.inseparable ? h('span', { class: 'badge badge-warn' }, '分不开')
          : h('span', { class: 'rank-d tiny muted' }, p.d.toFixed(3))))),
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h3', {}, '逐句归属'), h('span', { class: 'tiny faint' }, '按连续 3 句窗口')),
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', {}, '实际'), h('th', {}, '程序判断'), h('th', {}, '置信度'))),
        h('tbody', {}, attributions.map((a) => h('tr', {},
          h('td', {}, a.line.speaker),
          a.status === 'few'
            ? h('td', { class: 'faint' }, '样本不足')
            : a.r.inseparable
              ? h('td', { class: 'check-hint' }, '分不开')
              : h('td', { class: a.r.guess.name === a.line.speaker ? 'check-pass' : 'check-bad' }, a.r.guess.name),
          h('td', { class: 'tiny muted' }, a.status === 'ok' ? `${Math.round(a.r.confidence * 100)}%` : '—')))))))
  );
}