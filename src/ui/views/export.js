import { h, mount } from '../dom.js';
import { renderProse } from '../../core/render.js';
import { eventMessages } from '../../core/story.js';
import { snapshot, projectSchema, validateProject } from '../../core/project.js';
import { api } from '../../data/api.js';

function download(name,blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href:url, download:name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

function files({ state, actions, turn }) {
  const status = h('div',{class:'tiny muted',role:'status'});
  const backup = async () => {
    try {
      const pack = await snapshot(state,api);
      const blob = new Blob([JSON.stringify(pack)],{type:'application/json'});
      if (blob.size > 5000000) throw new Error('单世界超过 5 MB，当前版本无法完整恢复');
      download(pack.name+'.voice.json',blob);
      status.textContent = '已生成世界备份';
    } catch (e) { status.textContent = '备份失败 · '+e.message; }
  };
  const restore = async e => {
    const input = e.target;
    const selected = Array.from(input.files);
    input.value = '';
    if (!selected.length) return;
    try {
      if (turn) throw new Error('请先处理排练草稿');
      if (selected.length > 10 || selected.some(f => f.size > 5000000) ||
          selected.reduce((n,f) => n+f.size,0) > 10000000) throw new Error('最多 10 个文件，单个 5 MB，合计 10 MB');
      const schema = await projectSchema();
      const projects = [];
      for (const file of selected) projects.push(validateProject(JSON.parse(await file.text()),schema,true));
      if (!confirm('将新建 '+projects.length+' 个独立世界副本并切换至最后一个。原项目保持不变。继续吗？')) return;
      await api.restoreProjects(projects);
      actions.notify('已恢复 '+projects.length+' 个独立副本');
    } catch (err) { status.textContent = '导入失败 · '+err.message; }
  };
  return h('div',{ class:'card' },h('h3',{},'世界备份'),
    h('p',{class:'tiny muted'},'含本世界角色、私有记忆、场景与两条剧情线。请妥善保管。恢复始终新建副本。'),
    h('button',{class:'btn btn-sm',onclick:backup},'备份当前世界'),
    h('label',{class:'field',style:{marginTop:'12px'}},'恢复备份（可多选）',
      h('input',{type:'file',accept:'.json',multiple:true,'aria-label':'恢复备份',onchange:restore,style:{maxWidth:'100%'}})),
    status);
}

export function renderExport(ctx) {
  const { state, body, foot, inspector } = ctx;
  foot.hidden = true;
  const opts = {includeAction:true,includeNarration:true};
  const preview = h('textarea',{class:'manuscript',rows:18,'aria-label':'可编辑成稿',
    style:{width:'100%',resize:'vertical',boxSizing:'border-box'}});
  const source = h('select',{class:'select','aria-label':'成稿来源'},
    h('option',{value:'main'},'已采纳正史'),
    state.story.parallel && h('option',{value:'alt'},'当前平行线'));
  const base = state.messages.filter(m => !m.eventId);
  function paint() {
    const events = source.value === 'main' ? state.story.main : state.story.events;
    const selected = [...base,...eventMessages({events},state.scene.id)];
    preview.value = renderProse(selected,opts);
  }
  source.onchange = paint;
  const toggle = (key,label) => h('label',{class:'switch'},
    h('input',{type:'checkbox',checked:true,onchange:e => { opts[key]=e.target.checked; paint(); }}),label);
  const copy = h('button',{class:'btn btn-primary',onclick:async () => {
    try { await navigator.clipboard.writeText(preview.value); }
    catch { preview.select(); if (!document.execCommand('copy')) return ctx.actions.notify('请手动复制已选文本'); }
    ctx.actions.notify('已复制成稿');
  }},'复制正文');
  const save = ext => h('button',{class:'btn',onclick:() => {
    const prefix = source.value === 'alt' ? '平行线-' : '正史-';
    download(prefix+(state.scene.title || '场景')+'.'+ext,new Blob([preview.value],{type:'text/plain;charset=utf-8'}));
  }},'下载 .'+ext);
  mount(body,h('div',{class:'export-split'},
    h('div',{class:'stack'},h('div',{class:'card'},h('h3',{},'本场成稿'),source,
      toggle('includeAction','含动作描写'),toggle('includeNarration','含旁白'),
      h('div',{class:'stack'},copy,save('txt'),save('md')),
      h('p',{class:'tiny muted'},'可直接编辑预览。切换来源、选项或页面会重置修改，请先下载。')),
    files(ctx)),preview));
  paint();
  mount(inspector,h('div',{class:'hint-box'},'台词用引号，动作转为叙述，旁白独立成段。导出包含本场旧稿，不带检查结果、草稿或记忆。'));
}
