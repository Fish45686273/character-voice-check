import { h, toast } from './dom.js';
import { makeReader } from '../core/speech.js';

export const reader = makeReader();
window.addEventListener('pagehide',reader.reset);

export function listenButton(actor, getLine, label) {
  const p = reader.profile(actor);
  if (!p) return null;
  let busy = false;
  const button = h('button',{class:'btn btn-sm',title:p.mode==='mock' ? '测试音，无人声' : '发送本条台词给已配置的本机适配器',
    onclick:async () => {
      if (busy) { reader.stop(); return; }
      busy = true;
      button.textContent = '停止朗读';
      let retry = false;
      try { await reader.read(actor,getLine()); }
      catch (e) {
        if (e.name !== 'AbortError') {
          retry = true;
          toast(e instanceof TypeError ? '本机适配器不可用，请检查地址、跨域许可和服务状态' : e.message);
        }
      } finally {
        busy = false;
        button.textContent = retry ? '重试朗读' : label;
      }
    }},label);
  return button;
}

export function speechSettings(ctx) {
  const cast = ctx.analysis.inScene;
  const select = (label,items) => h('select',{class:'select','aria-label':label},
    items.map(([id,name]) => h('option',{value:id},name)));
  const actor = select('朗读角色',cast.map(c => [c.id,c.name]));
  const mode = select('朗读方式',[['off','关闭'],['mock','模拟测试音（无人声）'],['local','本机 WAV 适配器']]);
  const tone = select('模拟音色',[['','请选择'],['soft','柔和沙声'],['bright','明亮沙声']]);
  const endpoint = h('input',{class:'input',placeholder:'http://127.0.0.1:端口/路径',autocomplete:'off'});
  const voice = h('input',{class:'input',placeholder:'仅填音色代号，不填声样或密钥',autocomplete:'off'});
  const speed = h('input',{class:'input',type:'number',min:0.5,max:2,step:0.1});
  const field = (label,node) => h('label',{class:'field'},label,node);
  const mock = field('模拟音色',tone);
  const local = h('div',{},field('本机适配器地址',endpoint),field('音色代号',voice));
  const rate = field('语速',speed);
  const status = h('div',{class:'tiny muted',role:'status'});
  function show() {
    mock.style.display = mode.value === 'mock' ? '' : 'none';
    local.style.display = mode.value === 'local' ? '' : 'none';
    rate.style.display = mode.value === 'off' ? 'none' : '';
  }
  function load() {
    const p = reader.profile(actor.value);
    mode.value = p?.mode ?? 'off';
    endpoint.value = p?.endpoint ?? '';
    voice.value = p?.mode === 'local' ? p.voice : '';
    tone.value = p?.mode === 'mock' ? p.voice : '';
    speed.value = p?.speed ?? 1;
    status.textContent = p ? '已启用 · '+p.voice : '未启用';
    show();
  }
  actor.onchange = load;
  mode.onchange = show;
  load();
  const disable = h('button',{class:'btn btn-sm',onclick:() => { reader.reset(); load(); }},'全部关闭并清缓存');
  return h('div',{class:'card'},h('h3',{},'台词朗读'),
    h('p',{class:'tiny muted'},'默认关闭。逐人保存，仅当前页面有效。点击朗读才处理所选台词。本机模式请先核实适配器，不会自动寻找 WebUI。'),
    cast.length ? [field('朗读角色',actor),field('朗读方式',mode),mock,local,rate,
      h('div',{class:'row wrap'},
        h('button',{class:'btn btn-sm',onclick:() => {
          try {
            const localMode = mode.value === 'local';
            reader.configure(actor.value,mode.value === 'off' ? null : {mode:mode.value,
              voice:localMode ? voice.value.trim() : tone.value, endpoint:localMode ? endpoint.value.trim() : '',speed:Number(speed.value)});
            load();
          } catch (e) {
            reader.configure(actor.value,null);
            status.textContent = e.message + '。该角色朗读已关闭。';
          }
        }},'保存朗读设置'),
        disable),status]
      : [h('p',{},'请先在场景设置里添加角色。'),disable]);
}
