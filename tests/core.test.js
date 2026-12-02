import test from 'node:test';
import assert from 'node:assert/strict';

import { segment, sentenceLength, countOccurrences } from '../src/core/segment.js';
import { buildVocabulary, extractFeatures, hasEnoughSample } from '../src/core/fingerprint.js';
import { distance, blindTest, pairMatrix, SEPARATION_THRESHOLD } from '../src/core/distance.js';
import { checkConstraints, catchphraseGap, summarize } from '../src/core/constraints.js';
import { detectCensor } from '../src/core/censor.js';
import { parseProse } from '../src/core/parse.js';
import { renderProse } from '../src/core/render.js';

const CHEN = {
  name: '陈九',
  self_reference: { allow: ['老子', '我'], deny: ['在下', '本人', '鄙人'] },
  address: { 林小满: { allow: ['小子'], deny: ['林公子', '少侠'] } },
  catchphrase: ['他娘的'],
  register_deny: ['然而', '倘若', '方才', '岂非', '甚是'],
  knowledge_deny: ['电报', '火枪', '圣旨', '科举'],
  max_sentence_len: 30,
};

const SU = {
  name: '苏婉',
  self_reference: { allow: ['小女子'], deny: ['老子'] },
  address: { 林小满: { allow: ['公子'], deny: ['小子'] } },
  catchphrase: [],
  register_deny: ['他娘的', '老子'],
  knowledge_deny: [],
  max_sentence_len: 60,
};

const CHEN_LINES = [
  '小子，这趟镖老子不接。他娘的，雨还没停。',
  '老子跑了二十年北路，怕过谁？',
  '滚一边去，别在这儿碍事！',
];

const SU_LINES = [
  '小女子以为，倘若此刻贸然北上，岂非自陷险境。',
  '敢问公子，可曾想过家中双亲。',
  '此事关系重大，还望公子三思而后行。',
];

test('segment 按句末标点切分', () => {
  assert.deepEqual(segment('他娘的，雨还没停。走！'), ['他娘的，雨还没停。', '走！']);
});

test('segment 引号内不切分', () => {
  assert.deepEqual(segment('“小子，走。”'), ['“小子，走。”']);
});

test('segment 省略号成句', () => {
  assert.deepEqual(segment('他顿了顿……罢了。'), ['他顿了顿……', '罢了。']);
});

test('segment 空输入不产生空句', () => {
  assert.deepEqual(segment(''), []);
  assert.deepEqual(segment(null), []);
});

test('sentenceLength 排除标点', () => {
  assert.equal(sentenceLength('他娘的，雨还没停。'), 7);
  assert.equal(sentenceLength('“走！”'), 1);
});

test('countOccurrences 返回全部位置', () => {
  assert.deepEqual(countOccurrences('老子说老子来', '老子'), [0, 3]);
  assert.deepEqual(countOccurrences('abc', ''), []);
});

test('词表取并集，保证各角色特征维度对齐', () => {
  const vocab = buildVocabulary([CHEN, SU]);
  assert.ok(vocab.selfRef.includes('老子'));
  assert.ok(vocab.selfRef.includes('小女子'));
  assert.ok(vocab.catchphrase.includes('他娘的'));
  const a = extractFeatures(CHEN_LINES, vocab).features;
  const b = extractFeatures(SU_LINES, vocab).features;
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
});

test('粗话角色与文言角色在语域维度上分离', () => {
  const vocab = buildVocabulary([CHEN, SU]);
  const chen = extractFeatures(CHEN_LINES, vocab).features;
  const su = extractFeatures(SU_LINES, vocab).features;
  assert.ok(chen.coarse > su.coarse, '陈九粗话应高于苏婉');
  assert.ok(su.wenyan > chen.wenyan, '苏婉文言应高于陈九');
  assert.ok(distance(chen, su) > SEPARATION_THRESHOLD);
});

test('空样本被判定为样本不足', () => {
  const vocab = buildVocabulary([CHEN]);
  const { meta } = extractFeatures([], vocab);
  assert.equal(hasEnoughSample(meta), false);
  assert.equal(hasEnoughSample(extractFeatures(CHEN_LINES, vocab).meta), true);
});

test('相同指纹距离为零', () => {
  const vocab = buildVocabulary([CHEN]);
  const f = extractFeatures(CHEN_LINES, vocab).features;
  assert.equal(distance(f, f), 0);
});

test('盲测能把陈九的台词判回陈九', () => {
  const vocab = buildVocabulary([CHEN, SU]);
  const fps = [
    { id: 'chen', name: '陈九', features: extractFeatures(CHEN_LINES, vocab).features },
    { id: 'su', name: '苏婉', features: extractFeatures(SU_LINES, vocab).features },
  ];
  const probe = extractFeatures(['小子，这镖老子不接。他娘的，雨大得很。'], vocab).features;
  const r = blindTest(probe, fps);
  assert.equal(r.inseparable, false);
  assert.equal(r.guess.name, '陈九');
  assert.ok(r.confidence > 0);
});

test('两个几乎相同的角色被判为分不开，不硬猜', () => {
  const vocab = buildVocabulary([CHEN]);
  const base = extractFeatures(CHEN_LINES, vocab).features;
  const twin = { ...base };
  const fps = [
    { id: 'a', name: '陈九', features: base },
    { id: 'b', name: '赵铁头', features: twin },
  ];
  const r = blindTest(base, fps);
  assert.equal(r.inseparable, true);
  assert.equal(r.guess, null);
  assert.match(r.reason, /指纹距离过近/);
});

test('混淆矩阵按危险程度排序并给出 Top3', () => {
  const vocab = buildVocabulary([CHEN, SU]);
  const base = extractFeatures(CHEN_LINES, vocab).features;
  const fps = [
    { id: 'a', name: '陈九', features: base },
    { id: 'b', name: '赵铁头', features: { ...base } },
    { id: 'c', name: '苏婉', features: extractFeatures(SU_LINES, vocab).features },
  ];
  const { pairs, top } = pairMatrix(fps);
  assert.equal(pairs.length, 3);
  assert.equal(top.length, 3);
  assert.equal(pairs[0].inseparable, true);
  assert.ok(pairs[0].d <= pairs[1].d);
});

test('硬约束命中自称与语域，并给出原文位置', () => {
  const line = '在下以为，倘若此刻北上，岂非更稳妥？';
  const hits = checkConstraints(line, CHEN, '林小满');
  const words = hits.map((h) => h.fragment);
  assert.ok(words.includes('在下'));
  assert.ok(words.includes('倘若'));
  assert.ok(words.includes('岂非'));
  for (const h of hits) {
    assert.equal(line.slice(h.index, h.index + h.fragment.length), h.fragment);
  }
});

test('硬约束命中知识边界与称呼', () => {
  const hits = checkConstraints('林公子，拍个电报去京城。', CHEN, '林小满');
  const types = hits.map((h) => h.type);
  assert.ok(types.includes('address'));
  assert.ok(types.includes('knowledge'));
});

test('句长超限被捕获', () => {
  const long = '这趟镖无论如何老子都是不会接的因为北路上个月刚出了事死了七个人你懂不懂'.repeat(1) + '。';
  const hits = checkConstraints(long, CHEN, '林小满');
  assert.ok(hits.some((h) => h.type === 'length'));
});

test('合规台词零命中', () => {
  assert.deepEqual(checkConstraints('小子，这趟镖老子不接。', CHEN, '林小满'), []);
});

test('口头禅缺席是弱提示而非违规', () => {
  const quiet = ['镖不接。', '雨太大。', '路断了。', '改日再说。'];
  const gap = catchphraseGap(quiet, CHEN, 4);
  assert.ok(gap);
  assert.equal(summarize([], gap).level, 'hint');
  assert.equal(summarize([], null).level, 'pass');
  assert.equal(catchphraseGap(CHEN_LINES, CHEN, 4), null);
});

test('元语言拒绝被识别', () => {
  const r = detectCensor('抱歉，作为一个人工智能，我不能描写这类内容。');
  assert.equal(r.suspected, true);
});

test('角色台词里的我不能不被误判', () => {
  assert.equal(detectCensor('我不能接这趟镖，北路上个月刚死了人。').suspected, false);
  assert.equal(detectCensor('“小子，我不能答应你。”').suspected, false);
});

test('正常台词不触发拦截', () => {
  assert.equal(detectCensor('小子，这趟镖老子不接。他娘的，雨还没停。').suspected, false);
});

test('三种明确格式都能解析', () => {
  const text = [
    '陈九道：“小子，这趟镖老子不接。”',
    '“你当真不接？”林小满说。',
    '苏婉：此事还需从长计议。',
  ].join('\n');
  const { assigned, unassigned } = parseProse(text, ['陈九', '林小满', '苏婉']);
  assert.equal(assigned.length, 3);
  assert.equal(unassigned.length, 0);
  assert.deepEqual(assigned.map((a) => a.speaker), ['陈九', '林小满', '苏婉']);
});

test('无标记片段不猜，交作者指派', () => {
  const { assigned, unassigned } = parseProse('雨还没停，院子里积了水。', ['陈九']);
  assert.equal(assigned.length, 0);
  assert.equal(unassigned.length, 1);
});

test('未知说话人不被强行接受', () => {
  const { assigned, unassigned } = parseProse('路人甲道：“让开。”', ['陈九']);
  assert.equal(assigned.length, 0);
  assert.equal(unassigned.length, 1);
});

test('导出为正文式，动作转叙述句台词加引号', () => {
  const md = renderProse([
    { speaker: '林小满', kind: 'action', content: '把银子推过去' },
    { speaker: '林小满', kind: 'dialogue', content: '陈九，这趟镖你必须接。' },
    { speaker: '陈九', kind: 'action', content: '把酒碗往桌上一顿' },
    { speaker: '陈九', kind: 'dialogue', content: '小子，这趟镖老子不接。' },
  ]);
  assert.equal(
    md,
    '林小满把银子推过去。\n“陈九，这趟镖你必须接。”\n\n陈九把酒碗往桌上一顿。\n“小子，这趟镖老子不接。”\n'
  );
});

test('关闭动作后只留台词', () => {
  const md = renderProse(
    [
      { speaker: '陈九', kind: 'action', content: '顿碗' },
      { speaker: '陈九', kind: 'dialogue', content: '不接。' },
    ],
    { includeAction: false }
  );
  assert.equal(md, '“不接。”\n');
});

test('同样输入必得同样输出（可复算）', () => {
  const vocab = buildVocabulary([CHEN, SU]);
  const a = extractFeatures(CHEN_LINES, vocab);
  const b = extractFeatures(CHEN_LINES, vocab);
  assert.deepEqual(a, b);
});