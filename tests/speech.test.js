import test from 'node:test';
import assert from 'node:assert/strict';
import { mockWave, makeReader, localWave, localEndpoint } from '../src/core/speech.js';

const profile = {mode:'mock',voice:'soft',speed:1};
test('测试音是非空 PCM WAV，音色与语速可切换', async () => {
  const wav = mockWave('soft',1);
  const raw = Buffer.from(await wav.arrayBuffer());
  assert.equal(raw.toString('ascii',0,4),'RIFF');
  assert.equal(raw.toString('ascii',8,12),'WAVE');
  assert.equal(raw.readUInt32LE(40),raw.length-44);
  assert.equal(raw.readUInt16LE(20),1);
  assert.equal(raw.readUInt32LE(24),16000);
  assert.notDeepEqual(raw,Buffer.from(await mockWave('bright',1).arrayBuffer()));
  assert.ok(mockWave('soft',1.5).size < raw.length);
});

test('未启用与关闭均无请求，缓存按人物、台词、配置、世界、分支、版本和场景隔离',async () => {
  const seen = [], played = [];
  const r = makeReader({mock:async args => { seen.push(args); return args.voice; }},async x => played.push(x));
  r.enter('w','s',false,1);
  await r.read('a','雨停了。');
  assert.equal(seen.length,0);
  r.configure('a',profile);
  r.configure('b',profile);
  const say = (who='a') => r.read(who,'雨停了。');
  await say(); await say(); await say('b');
  assert.equal(seen.length,2);
  await r.read('a','下雨了。');
  r.configure('a',{...profile,voice:'bright'});
  await say();
  assert.equal(played.at(-1),'bright');
  r.configure('a',{...profile,speed:1.5});
  await say();
  assert.equal(seen.at(-1).speed,1.5);
  for (const scope of [['w','s',true,1],['w','s',true,2],['w','s2',true,2]]) {
    r.enter(...scope); await say();
  }
  assert.equal(seen.length,8);
  r.enter('w2','s2',true,2);
  await say();
  assert.equal(seen.length,8);
  r.configure('a',{...profile,speed:1.5}); await say();
  r.configure('a',null); await say();
  assert.equal(seen.length,9);
});

test('延迟返回的已取消请求不播放、不缓存，失败后可以重试', async () => {
  let calls=0, finish;
  const played = [];
  const reader = makeReader({mock:async () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { finish=resolve; });
    if (calls === 2) throw new Error('服务失败');
    return 'ok';
  }},async x => played.push(x));
  reader.enter('w','s',false,1);
  reader.configure('a',profile);
  const pending = reader.read('a','你好');
  reader.stop(); finish('late');
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(reader.read('a','你好'),/服务失败/);
  await reader.read('a','你好');
  assert.deepEqual(played,['ok']);
  assert.equal(calls,3);
});

test('只准显式回环地址，禁重定向、凭据、查询串和非 WAV 返回',async t => {
  for (const target of ['https://example.invalid/a','http://localhost:8099/a','http://127.0.0.1:9010@other.invalid/api',
    'http://127.0.0.1:8000/a?data=1','http://127.0.0.1:80/path','http://127.0.0.1:9000/a#other']) {
    assert.throws(() => localEndpoint(target));
  }
  const endpoint='http://127.0.0.1:9876/sample';
  const fetcher = t.mock.method(globalThis,'fetch',async () => new Response('bad',{headers:{'Content-Type':'audio/wav'}}));
  await assert.rejects(localWave({endpoint,text:'演示',voice:'a',speed:1,metadata:'不要发送'}),/格式错误/);
  const [url,opts] = fetcher.mock.calls[0].arguments;
  assert.equal(url,endpoint);
  assert.deepEqual(JSON.parse(opts.body),{text:'演示',voice:'a',speed:1});
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.cache,'no-store');
});
