// 角色卡分两层：
//   人物本体 —— 跨世界观通用（自称、口头禅、语域、句长）。粗人到哪个世界都是粗人。
//   世界约束 —— 绑定某个世界观（知识边界、称呼表）。「不能提电报」只在有电报的世界才有意义。
// 调用到别的世界观时只带本体，世界约束留空并提示作者单独配置，
// 否则会拿旧世界的事实去判新世界，产生假违规。

export const PERSONA_FIELDS = ['self_reference', 'catchphrase', 'register_deny', 'max_sentence_len'];
export const WORLD_FIELDS = ['address', 'knowledge_deny', 'knowledge_notes'];

export function resolveCard(character, worldId) {
  const base = character?.card ?? {};
  const rules = character?.worldRules?.[worldId] ?? {};
  return {
    self_reference: base.self_reference ?? { allow: [], deny: [] },
    catchphrase: base.catchphrase ?? [],
    register_deny: base.register_deny ?? [],
    max_sentence_len: Number(base.max_sentence_len) || 0,
    address: rules.address ?? {},
    knowledge_deny: rules.knowledge_deny ?? [],
    knowledge_notes: rules.knowledge_notes ?? '',
  };
}

export function isCrossWorld(character, worldId) {
  return Boolean(character?.originWorldId) && character.originWorldId !== worldId;
}

// 跨世界观且这个世界还没配过约束 —— 界面必须提示，不能静默当作「无约束」
export function needsWorldRules(character, worldId) {
  return isCrossWorld(character, worldId) && !character?.worldRules?.[worldId];
}

export function personaOf(character) {
  const c = resolveCard(character, character?.originWorldId);
  return Object.fromEntries(PERSONA_FIELDS.map((k) => [k, c[k]]));
}