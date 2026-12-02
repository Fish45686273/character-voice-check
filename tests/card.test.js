import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCard, isCrossWorld, needsWorldRules, PERSONA_FIELDS, WORLD_FIELDS } from '../src/core/card.js';

const CHEN = {
  id: 'chen', name: '陈九', originWorldId: 'biao',
  card: {
    self_reference: { allow: ['老子', '我'], deny: ['在下'] },
    catchphrase: ['他娘的'],
    register_deny: ['倘若', '岂非'],
    max_sentence_len: 30,
  },
  worldRules: {
    biao: {
      address: { 林小满: { allow: ['小子'], deny: ['林公子'] } },
      knowledge_deny: ['电报', '火枪'],
      knowledge_notes: '不识字',
    },
  },
};

test('本世界观下解析出完整约束', () => {
  const c = resolveCard(CHEN, 'biao');
  assert.deepEqual(c.knowledge_deny, ['电报', '火枪']);
  assert.deepEqual(c.address.林小满.allow, ['小子']);
  assert.equal(c.max_sentence_len, 30);
});

test('跨世界观只带本体，世界约束为空', () => {
  const c = resolveCard(CHEN, 'xian');
  assert.deepEqual(c.self_reference, { allow: ['老子', '我'], deny: ['在下'] });
  assert.deepEqual(c.catchphrase, ['他娘的']);
  assert.deepEqual(c.register_deny, ['倘若', '岂非']);
  assert.equal(c.max_sentence_len, 30);
  assert.deepEqual(c.knowledge_deny, []);
  assert.deepEqual(c.address, {});
  assert.equal(c.knowledge_notes, '');
});

test('为新世界单独配置后生效，且不污染原世界', () => {
  const copy = JSON.parse(JSON.stringify(CHEN));
  copy.worldRules.xian = { knowledge_deny: ['飞剑'], address: {}, knowledge_notes: '没见过灵根' };
  assert.deepEqual(resolveCard(copy, 'xian').knowledge_deny, ['飞剑']);
  assert.deepEqual(resolveCard(copy, 'biao').knowledge_deny, ['电报', '火枪']);
});

test('跨世界观判定与待配置提示', () => {
  assert.equal(isCrossWorld(CHEN, 'biao'), false);
  assert.equal(isCrossWorld(CHEN, 'xian'), true);
  assert.equal(needsWorldRules(CHEN, 'xian'), true);
  assert.equal(needsWorldRules(CHEN, 'biao'), false);
  const configured = { ...CHEN, worldRules: { ...CHEN.worldRules, xian: {} } };
  assert.equal(needsWorldRules(configured, 'xian'), false);
});

test('无出身世界观的角色不判为跨世界', () => {
  const orphan = { id: 'x', card: {} };
  assert.equal(isCrossWorld(orphan, 'biao'), false);
  assert.equal(needsWorldRules(orphan, 'biao'), false);
});

test('缺字段时给出安全默认值，不抛错', () => {
  const c = resolveCard({}, 'biao');
  assert.deepEqual(c.self_reference, { allow: [], deny: [] });
  assert.equal(c.max_sentence_len, 0);
  assert.deepEqual(c.address, {});
});

test('字段分类不重叠且覆盖全部约束项', () => {
  const all = [...PERSONA_FIELDS, ...WORLD_FIELDS];
  assert.equal(new Set(all).size, all.length);
  const keys = Object.keys(resolveCard(CHEN, 'biao'));
  assert.deepEqual(keys.sort(), all.sort());
});