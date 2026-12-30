import { h } from './dom.js';
import { reviewVoice } from '../core/voice-review.js';

export function voiceReport({ state, analysis }, actor, lines, earlier) {
  const previous = earlier.filter(m => m.kind === 'dialogue' && m.speaker === actor.name).slice(-5);
  const other = earlier.findLast(m => m.kind === 'dialogue' && m.speaker !== actor.name);
  const report = reviewVoice(analysis.inScene,state.currentWorldId,actor,lines,previous.map(m => m.content),other?.speaker);
  return h('div', { class:'notice', style:{ maxHeight:'26vh', overflow:'auto' } },
    h('strong', {}, report.title),
    report.hits.map(hit => h('div', { class:'check-bad' }, hit.label+'「'+hit.fragment+'」'+hit.detail)),
    report.evidence.map(e => h('div', { class:'tiny muted' }, e)),
    h('div',{ class:'tiny faint' },'词表按字面计数。前段取此前最多五条本场台词，称呼规则按上一位对话者推测。'));
}

export function referencePanel(ctx) {
  const { analysis, state } = ctx;
  const select = h('select',{class:'select','aria-label':'参考盲测角色'},
    analysis.inScene.map(c => h('option',{value:c.id},c.name)));
  const output = h('div',{});
  function run() {
    const actor = analysis.inScene.find(c => c.id === select.value);
    if (!actor) return;
    const lines = state.messages.filter(m => m.kind === 'dialogue' && m.speaker === actor.name).slice(-3);
    output.replaceChildren(h('p',{},lines.map(m => '“'+m.content+'”').join(' ')),
      voiceReport(ctx,actor,lines.map(m => m.content),state.messages.slice(0,state.messages.indexOf(lines[0]))));
  }
  return h('div',{class:'card'},h('h3',{},'独立参考盲测'),
    h('p',{class:'tiny muted'},'在角色卡填写本世界参考台词。取本场最近三条台词，按句去重后与参考库比对。'),
    h('div',{class:'row wrap'},select,h('button',{class:'btn btn-sm',onclick:run},'对照参考台词')),output);
}
