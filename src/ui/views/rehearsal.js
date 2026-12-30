import { listenButton, reader } from '../speech.js';
import { voiceReport } from '../voice.js';
import { splitTurn } from '../../core/director.js';
import { h, mount, avatar, emptyState, highlightHits } from '../dom.js';
import { icon } from '../icons.js';

function groupMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (m.kind === 'director') continue;
    const last = out[out.length - 1];
    if (last && last.items[0].eventId === m.eventId && last.speaker === m.speaker && last.items.length === 1 && last.items[0].kind === 'action' && m.kind === 'dialogue') last.items.push(m);
    else out.push({ speaker: m.speaker, items: [m] });
  }
  return out;
}

export function renderRehearsal(ctx) {
  const { state, analysis, actions, body, foot, inspector } = ctx;
  const { scene, messages } = state;
  const authorName = analysis.authorName;

  mount(body, messages.length
    ? groupMessages(messages).map((g) => renderGroup(g, ctx, authorName))
    : emptyState('rehearsal', '这场戏还没有台词。说第一句，或者点一个角色让他开口。', null, null));

  foot.hidden = false;
  mount(foot, renderComposer(ctx));

  renderInspector(ctx, inspector);
}

function renderGroup(group, ctx, authorName) {
  const { analysis, actions, state } = ctx;
  const mine = group.speaker === authorName;
  const char = analysis.byName.get(group.speaker);
  const dialogue = group.items.find((m) => m.kind === 'dialogue');
  const check = dialogue ? analysis.checks.get(dialogue.id) : null;

  const bubble = h('div', { class: 'bubble' },
    group.items.map((m) => {
      if (m.kind === 'action') return h('div', { class: 'line-action' }, m.content);
      if (m.kind === 'narration') return h('div', { class: 'line-action' }, m.content);
      const hits = analysis.checks.get(m.id)?.hits ?? [];
      return h('div', { class: 'line-dialogue', id: 'line-' + m.id, tabindex: '-1' }, '“', highlightHits(m.content, hits), '”');
    })
  );

  const level = check?.summary?.level;
  const checkBar = check ? h('div', { class: 'msg-check' },
    h('span', { class: level === 'pass' ? 'check-pass' : level === 'bad' ? 'check-bad' : 'check-hint' },
      check.summary.text),
    dialogue.eventId ? h('span', { class: 'tiny muted' }, '已记录 · ' + dialogue.eventId) :
    h('div', { class: 'msg-actions' },
      !mine ? h('button', {
        class: 'btn btn-ghost btn-sm',
        onclick: () => actions.rewrite(dialogue.id),
      }, '重写这句') : null,
      h('button', {
        class: 'btn btn-ghost btn-sm',
        onclick: () => actions.deleteMessage(dialogue.id),
      }, '删除')
    )
  ) : null;

  const notices = [];
  if (check?.censor?.suspected) {
    notices.push(h('div', { class: 'notice' },
      h('div', {}, '⚠ 这条疑似被审查拦截，未纳入区分度统计'),
      h('div', { class: 'tiny faint', style: { marginTop: '4px' } },
        '判据：' + check.censor.reasons.join('；') + '。只能识别明显拒绝，模型悄悄抹平描写的情况识别不了。'),
      !dialogue.eventId && h('div', { class: 'notice-actions' },
        h('button', { class: 'btn btn-sm', onclick: () => actions.rewrite(dialogue.id) }, '重写原句'),
        h('button', { class: 'btn btn-sm', onclick: () => actions.editMessage(dialogue.id) }, '手动改写'),
        h('button', { class: 'btn btn-sm', onclick: () => actions.rewrite(dialogue.id, '降低描写强度，只写台词') }, '降低描写强度')
      )
    ));
  }
  if (check?.voice?.mismatch) {
    notices.push(h('div', { class: 'notice' },
      `⚠ 这段语言更像 ${check.voice.guess.name}，不像 ${group.speaker}（置信度 ${(check.voice.confidence * 100).toFixed(0)}%）`));
  } else if (check?.voice?.inseparable) {
    notices.push(h('div', { class: 'notice' }, `⚠ 分不开：${check.voice.reason}。可以再补几句台词对比。`));
  }
  if (check?.hits?.length) {
    notices.push(h('div', { class: 'notice notice-bad' },
      check.hits.map((hit) => h('div', {}, `${hit.label}「${hit.fragment}」— ${hit.detail}`))));
  }

  return h('div', { class: 'msg', dataset: { mine: String(mine) } },
    avatar(group.speaker, char?.tint),
    h('div', { class: 'msg-main' },
      h('div', { class: 'msg-head' },
        h('strong', {}, group.speaker),
        h('span', { class: 'faint tiny' }, mine ? '你' : (char?.identity ?? ''))),
      bubble, checkBar,
      dialogue && listenButton(dialogue.actor ?? char?.id, () => dialogue.content, '朗读台词'), notices
    )
  );
}

function renderComposer(ctx) {
  const { state, analysis, actions } = ctx;
  if (ctx.turn) {
    const t = ctx.turn;
    const busy = !!t.controller;
    const report = h('div', {});
    function inspect() {
      const lines = splitTurn(t.text,t.target.name).filter(m => m.kind === 'dialogue').map(m => m.content);
      const history = t.before ? state.messages.slice(0,state.messages.findIndex(m => m.id === t.before)) : state.messages;
      mount(report,lines.length ? voiceReport(ctx,t.target,lines,history) : '只有动作，无台词可查');
    }
    const button = (label, onclick) => h('button', { class: 'btn btn-sm', onclick }, label);
    return h('div', { class: 'composer' },
      h('div', { class: 'composer-top' },
        h('strong', {}, t.target.name + (busy ? ' · 演绎中' : t.before ? ' · 替换台词草稿' : ' · 草稿')),
        busy ? button('中断', actions.cancelTurn) : [
          listenButton(t.target.id, () => splitTurn(t.text,t.target.name).find(m => m.kind === 'dialogue')?.content ?? '', '试听草稿'),
          button('检查台词', inspect), !t.before && button('见闻与后果', actions.review),
          button('采纳', actions.accept), button('重试', actions.retry), button('弃用', actions.cancelTurn)]),
      h('textarea', { class: 'textarea', rows: 3, 'aria-label': '演绎草稿', readonly: busy,
        oninput: e => { reader.stop(); t.text = e.target.value; report.replaceChildren(); } }, t.text), report,
      h('div', { class: 'tiny faint' }, (state.story.parallel ? '平行线' : '正史') +
        (t.before ? ' · 替换旧稿' : ' · ' + (t.review.witnesses ?? state.scene.participants).length + ' 人见闻 · ' +
          (t.review.effects?.length ?? 0) + ' 项变化') + '。刷新或切场清除草稿，重试保留名单，请重新确认转告与后果。'));
  }
  const options = analysis.inScene.map((c) =>
    h('option', { value: c.id, selected: c.id === state.namedSpeaker }, c.name));

  const preview = h('div', { class: 'tiny faint' }, '括号内为动作，其余为台词。Ctrl+Enter 发送。');

  const ta = h('textarea', {
    class: 'textarea', id: 'composerInput', rows: '2',
    placeholder: '（把银子推过去）陈九，这趟镖你必须接。',
    'aria-label': '你的台词',
    oninput: () => {
      const v = ta.value;
      const m = v.match(/^[（(]([^）)]*)[）)]\s*([\s\S]*)$/);
      mount(preview, m
        ? [h('span', { class: 'action-hl' }, `动作：${m[1] || '（空）'}`), '　', `台词：${m[2] || '（空）'}`]
        : ['括号内为动作，其余为台词。Ctrl+Enter 发送。']);
    },
    onkeydown: (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submit(); }
    },
  });

  const sendBtn = h('button', { class: 'btn btn-primary', onclick: () => submit() }, '发送并记录');

  async function submit() {
    const text = ta.value.trim();
    if (!text) return;
    sendBtn.disabled = true;
    ta.disabled = true;
    try {
      await actions.send(text);
      ta.value = '';
      mount(preview, '括号内为动作，其余为台词。Ctrl+Enter 发送。');
    } catch (err) {
      actions.reportError(err);
    } finally {
      sendBtn.disabled = false;
      ta.disabled = false;
      ta.focus();
    }
  }

  return h('div', { class: 'composer' },
    h('div', { class: 'composer-top' },
      h('button', { class: 'btn btn-sm', onclick: actions.history },
        state.story.parallel ? '平行线 · 事件与分支' : '正史 · 事件与分支'),
      h('span', { class: 'tiny muted' }, '你扮演'),
      h('strong', { class: 'tiny' }, analysis.authorName ?? '（未设置）'),
      h('span', { class: 'tiny muted' }, '点名'),
      h('select', {
        class: 'select',
        'aria-label': '点名下一个发言者',
        onchange: (e) => actions.setNamed(e.target.value),
      }, options),
      h('button', { class: 'btn btn-sm', onclick: () => actions.step(false) }, '演一步'),
      h('button', { class: 'btn btn-sm', onclick: () => actions.step(true), title: '优先回应点名，兼顾角色目标和近期发言量' }, '自动选角一步'),
      h('span', { class: actions.backendMode() === 'real' ? 'badge badge-check tiny' : 'badge badge-warn tiny' },
        actions.backendMode() === 'real' ? '已接后端' : '本地演示')
    ),
    h('div', { class: 'composer-row' }, ta, sendBtn),
    preview
  );
}

function renderInspector(ctx, inspector) {
  const { state, analysis, actions } = ctx;
  const flagged = state.messages.flatMap((msg) =>
    (analysis.checks.get(msg.id)?.hits ?? []).map((hit) => ({ msg, hit })));

  const voiceCard = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('h3', {}, '易混角色'), h('button', { class: 'btn btn-ghost btn-sm check-pass', onclick: () => actions.go('compare') }, '对比指纹 →')),
    analysis.matrix.top.length
      ? analysis.matrix.top.map((p, i) => h('div', { class: 'rank-row' },
          h('span', { class: 'rank-no' }, String(i + 1)),
          h('span', { class: 'rank-pair' }, `${p.a} ↔ ${p.b}`),
          p.inseparable
            ? h('span', { class: 'badge badge-warn' }, '分不开')
            : h('span', { class: 'rank-d tiny muted' }, p.d.toFixed(3))))
      : h('div', { class: 'tiny faint' }, '本场可统计的角色不足两个。')
  );

  const constraintCard = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('h3', {}, '硬约束违规'),
      flagged.length ? h('span', { class: 'badge badge-bad' }, `${flagged.length} 处`) : null),
    flagged.length
      ? flagged.map(({ msg, hit }) =>
          h('div', { class: 'constraint-row' },
            h('button', {
              class: 'constraint-link grow tiny', title: msg.content,
              onclick: () => {
                actions.closePanel();
                const target = document.getElementById('line-' + msg.id);
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
              },
            }, h('span', { class: 'constraint-speaker' }, msg.speaker), hit.label,
            h('span', { class: 'constraint-hit' }, `「${hit.fragment}」`)),
            h('button', { class: 'btn btn-sm', onclick: () => actions.rewrite(msg.id) }, '重写')))
      : h('div', { class: 'tiny check-pass' }, '本场没有命中硬约束。')
  );

  const pendingCard = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('h3', {}, '待确认认知'), h('span', { class: 'tiny faint' }, '勾选后写入')),
    state.pending.length
      ? [
          ...state.pending.map((p) => h('label', { class: 'switch' },
            h('input', { type: 'checkbox', dataset: { pending: p.id } }),
            h('span', { class: 'tiny grow' },
              `${analysis.byId.get(p.characterId)?.name ?? p.characterId}：${p.content}`,
              p.visibility === 'private' ? h('span', { class: 'badge badge-warn', style: { marginLeft: '6px' } }, icon('lock', 12), '私有') : null))),
          h('button', {
            class: 'btn btn-primary btn-sm',
            onclick: (e) => {
              const ids = [...inspector.querySelectorAll('input[data-pending]:checked')].map((i) => i.dataset.pending);
              if (!ids.length) { actions.reportError(new Error('先勾选要写回的认知')); return; }
              actions.confirmPending(ids);
            },
          }, '确认写回选中项'),
        ]
      : h('div', { class: 'tiny faint' }, '没有待确认的认知。')
  );

  const crossCard = analysis.crossWorld.length
    ? h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('h3', {}, '跨世界观调用'), h('span', { class: 'badge badge-warn' }, '只带本体')),
        analysis.crossWorld.map((c) => h('div', { class: 'constraint-row' },
          h('span', { class: 'grow tiny' },
            `${c.name} 出身《${actions.worldName(c.originWorldId)}》`,
            c.needsRules ? h('span', { class: 'badge badge-bad', style: { marginLeft: '6px' } }, '本世界约束未配') : null),
          h('button', { class: 'btn btn-sm', onclick: (e) => actions.openCharacter(c.id, e.currentTarget) }, '配置'))),
        h('div', { class: 'tiny faint', style: { marginTop: '6px' } },
          '性格、自称、口头禅、句长照常生效；知识边界与称呼表按本世界单独配置。'))
    : null;

  mount(inspector, crossCard, voiceCard, constraintCard, pendingCard,
    h('div', { class: 'hint-box' },
      '点击违规条目可定位原句。角色的动机、态度和立场还需要你结合剧情判断。'));
}