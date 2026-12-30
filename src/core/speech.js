// 仅在作者点击时运行。适配器没有世界、角色卡、记忆或文本模型配置的访问参数。
export function localEndpoint(value) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/[a-zA-Z0-9_/-]+$/.test(value))
    throw new Error('请填本机适配器完整地址，限 http://127.0.0.1:端口/路径');
  const url = new URL(value);
  if (!url.port || url.port < 1024) throw new Error('端口应为 1024 至 65535');
  return url.href;
}

// 短促的沙声，仅验证 WAV、音色切换和播放器。没有语音合成模型。
export function mockWave(voice, speed) {
  const rate = 16000, samples = Math.round(rate * 0.75 / speed);
  const buffer = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buffer);
  const u16 = (i,n) => v.setUint16(i,n,true);
  const u32 = (i,n) => v.setUint32(i,n,true);
  const label = (i,s) => [...s].forEach((ch,j) => v.setUint8(i+j,ch.charCodeAt(0)));
  label(0,'RIFF'); u32(4,buffer.byteLength-8); label(8,'WAVEfmt ');
  u32(16,16); u16(20,1); u16(22,1); u32(24,rate); u32(28,rate*2);
  u16(32,2); u16(34,16); label(36,'data'); u32(40,samples*2);
  let seed = 17, last = 0;
  const filter = voice === 'soft' ? 0.82 : 0.32;
  for (let i=0;i<samples;i++) {
    seed = (seed * 16807) % 2147483647;
    last = filter*last + (1-filter)*(seed/1073741824-1);
    v.setInt16(44+i*2, last*4800*Math.sin(Math.PI*i/samples)**2,true);
  }
  return new Blob([buffer],{type:'audio/wav'});
}

export async function localWave({ endpoint, text, voice, speed },signal) {
  const response = await fetch(localEndpoint(endpoint), {
    method:'POST', signal, redirect:'error', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json',Accept:'audio/wav'},
    body:JSON.stringify({text,voice,speed})
  });
  if (!response.ok || !response.body || !/^audio\/(x-)?wav(;|$)/i.test(response.headers.get('content-type') ?? ''))
    throw new Error('本机适配器没有返回 WAV，请检查服务和音色');
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8*1024*1024) {
      await reader.cancel();
      throw new Error('本句音频超过 8 MiB');
    }
    chunks.push(value);
  }
  const audio = new Blob(chunks,{type:'audio/wav'});
  const head = await audio.slice(0,12).text();
  if (size <= 44 || !head.startsWith('RIFF') || head.slice(-4) !== 'WAVE')
    throw new Error('本机音频格式错误');
  return audio;
}

export function playBlob(blob,signal) {
  return new Promise((resolve,reject) => {
    const audio = new Audio();
    const url = URL.createObjectURL(blob);
    function finish(error) {
      signal.removeEventListener('abort',cancel);
      audio.onended = audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      if (error) reject(error); else resolve();
    }
    const cancel = () => finish(signal.reason);
    signal.addEventListener('abort',cancel,{once:true});
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error('请检查音频编码或浏览器播放权限'));
    audio.src = url;
    audio.play().catch(() => finish(new Error('播放失败，请检查浏览器权限再试')));
  });
}

export function makeReader(adapters = {mock:({voice,speed}) => mockWave(voice,speed),local:localWave}, play = playBlob) {
  const profiles = new Map(), cache = new Map();
  let active, scope;
  function stop() {
    active?.abort();
    active = null;
  }
  function clear() {
    stop();
    cache.clear();
  }
  function reset() {
    clear();
    profiles.clear();
  }
  function configure(actor, profile) {
    if (!actor) throw new Error('请先选择角色');
    if (profile) {
      if (!Object.hasOwn(adapters,profile.mode) || !/^[\p{L}\p{N}_-]{1,64}$/u.test(profile.voice) ||
          !Number.isFinite(profile.speed) || profile.speed < 0.5 || profile.speed > 2)
        throw new Error('请选择音色或输入音色代号，语速应为 0.5 至 2');
      if (profile.mode === 'local') localEndpoint(profile.endpoint);
    }
    stop();
    cache.clear();
    if (profile) profiles.set(actor,{...profile}); else profiles.delete(actor);
  }
  function enter(world,scene,parallel,revision) {
    const next = JSON.stringify([world,scene,parallel,revision]);
    if (scope?.world !== world) reset();
    if (scope?.key !== next) { stop(); cache.clear(); }
    scope = {world,key:next};
  }
  async function read(actor,text) {
    const profile = profiles.get(actor);
    if (!profile || !scope) return;
    if (!text.trim() || text.length > 1000) throw new Error('请选择有台词的一条，限 1000 字');
    stop();
    const controller = active = new AbortController();
    const {signal} = controller;
    const key = JSON.stringify([scope.key,actor,profile,text]);
    let timer;
    try {
      let blob = cache.get(key);
      if (!blob) {
        timer = setTimeout(() => controller.abort(new Error('本机合成超时')),60000);
        blob = await adapters[profile.mode]({...profile,text},signal);
        clearTimeout(timer);
        signal.throwIfAborted();
        if (cache.size >= 6) cache.delete(cache.keys().next().value);
        cache.set(key,blob);
      }
      await play(blob,signal);
    } catch (e) {
      if (!signal.aborted) cache.delete(key);
      throw signal.reason ?? e;
    } finally {
      clearTimeout(timer);
      if (active === controller) active = null;
    }
  }
  return {configure,enter,read,stop,clear,reset,profile:actor => profiles.get(actor)};
}
