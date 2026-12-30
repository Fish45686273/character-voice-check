import { distinct } from '../core/voice-review.js';
import { buildVocabulary, extractFeatures, hasEnoughSample } from '../core/fingerprint.js';
import { pairMatrix, matrixGrid, blindTest } from '../core/distance.js';
import { checkConstraints, catchphraseGap, summarize } from '../core/constraints.js';
import { detectCensor } from '../core/censor.js';
import { resolveCard, isCrossWorld, needsWorldRules } from '../core/card.js';
import { settings } from '../data/settings.js';

function dialoguesOf(messages, name) {
  return messages.filter((m) => m.kind === 'dialogue' && m.speaker === name);
}

// 留一法：被测片段必须先从基线里剔除，否则等于拿自己跟包含自己的样本比，必然判对。
function baselineExcluding(messages, name, excludeIds, vocab) {
  const lines = dialoguesOf(messages, name)
    .filter((m) => !excludeIds.has(m.id))
    .map((m) => m.content);
  return extractFeatures(distinct(lines, messages.filter(m => excludeIds.has(m.id)).map(m => m.content)), vocab);
}

export function analyze(state) {
  const { characters, scene, messages, currentWorldId } = state;
  if (!scene) {
    return {
      inScene: [], vocab: buildVocabulary([]), fingerprints: [], usable: [],
      matrix: { pairs: [], top: [] }, grid: [], checks: new Map(),
      authorName: null, byName: new Map(), byId: new Map(characters.map((c) => [c.id, c])),
      crossWorld: [],
    };
  }

  const inScene = characters.filter((c) => scene.participants.includes(c.id));
  const byName = new Map([...characters,...inScene].map((c) => [c.name, c]));
  const cards = new Map(inScene.map((c) => [c.name, resolveCard(c, currentWorldId)]));
  const vocab = buildVocabulary([...cards.values()]);

  const crossWorld = inScene
    .filter((c) => isCrossWorld(c, currentWorldId))
    .map((c) => ({ id: c.id, name: c.name, needsRules: needsWorldRules(c, currentWorldId), originWorldId: c.originWorldId }));

  const fingerprints = inScene.map((c) => {
    const r = extractFeatures(dialoguesOf(messages, c.name).map((m) => m.content), vocab);
    return { id: c.id, name: c.name, tint: c.tint, features: r.features, meta: r.meta, enough: hasEnoughSample(r.meta) };
  });

  const usable = fingerprints.filter((f) => f.enough);
  const matrix = pairMatrix(usable);
  const grid = matrixGrid(usable);

  const checks = new Map();
  const authorName = characters.find((c) => c.id === scene.authorAs)?.name;

  messages.forEach((msg, i) => {
    if (msg.kind !== 'dialogue') return;
    const card = cards.get(msg.speaker);
    const censor = detectCensor(msg.content);

    if (!card || msg.speaker === authorName) {
      checks.set(msg.id, {
        hits: [], gap: null, censor, voice: null,
        summary: censor.suspected ? { level: 'hint', text: '⚠ 疑似被审查拦截' } : { level: 'pass', text: '✓ 通过' },
      });
      return;
    }

    const prev = [...messages.slice(0, i)].reverse().find((m) => m.kind === 'dialogue' && m.speaker !== msg.speaker);
    const hits = checkConstraints(msg.content, card, prev?.speaker);
    const recent = dialoguesOf(messages.slice(0, i + 1), msg.speaker).map((m) => m.content);
    const gap = catchphraseGap(recent, card, 4);

    let voice = null;
    if (!censor.suspected && usable.length >= 2) {
      const windowMsgs = dialoguesOf(messages.slice(0, i + 1), msg.speaker).slice(-settings().window);
      const ids = new Set(windowMsgs.map((m) => m.id));
      const probe = extractFeatures(distinct(windowMsgs.map((m) => m.content)), vocab);
      if (hasEnoughSample(probe.meta)) {
        const baselines = usable.map((f) => {
          const b = baselineExcluding(messages, f.name, ids, vocab);
          return { id: f.id, name: f.name, features: b.features, enough: hasEnoughSample(b.meta) };
        }).filter((f) => f.enough);
        if (baselines.length >= 2 && baselines.some(b => b.name === msg.speaker)) {
          const r = blindTest(probe.features, baselines);
          voice = { ...r, actual: msg.speaker, mismatch: !!r.guess && r.guess.name !== msg.speaker };
        }
      }
    }

    let summary = summarize(hits, gap);
    if (censor.suspected) summary = { level: 'hint', text: '⚠ 疑似被审查拦截' };
    else if (voice?.mismatch) summary = { level: 'bad', text: `⚠ 更像${voice.guess.name}` };
    else if (voice?.inseparable) summary = { level: 'hint', text: '⚠ 与他人的语言分不开' };

    checks.set(msg.id, { hits, gap, censor, summary, voice });
  });

  return {
    inScene, vocab, fingerprints, usable, matrix, grid, checks, authorName, cards, crossWorld,
    byName, byId: new Map(characters.map((c) => [c.id, c])),
  };
}

export function inspectText(lines, characters, worldId) {
  // 词表只取实际出场的人：把全库（含其他世界观）角色的口头禅纳入会凭空增加噪声维度
  const speakers = new Set(lines.map((l) => l.speaker));
  const pool = characters.filter((c) => speakers.has(c.name));
  const vocab = buildVocabulary(pool.map((c) => resolveCard(c, worldId)));
  const grouped = new Map();
  for (const line of lines) {
    if (!grouped.has(line.speaker)) grouped.set(line.speaker, []);
    grouped.get(line.speaker).push(line.dialogue);
  }
  const fingerprints = [...grouped.entries()].map(([name, ds]) => {
    const r = extractFeatures(ds, vocab);
    return { id: name, name, features: r.features, meta: r.meta, enough: hasEnoughSample(r.meta) };
  });
  const usable = fingerprints.filter((f) => f.enough);
  return { fingerprints, usable, matrix: pairMatrix(usable), grid: matrixGrid(usable), vocab };
}