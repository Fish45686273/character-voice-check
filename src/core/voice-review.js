import { segment, countOccurrences } from './segment.js';
import { buildVocabulary, extractFeatures, hasEnoughSample, WENYAN, COARSE, MODALS } from './fingerprint.js';
import { blindTest, distance, SEPARATION_THRESHOLD } from './distance.js';
import { resolveCard } from './card.js';
import { checkConstraints } from './constraints.js';

const key = s => s.normalize('NFKC').replace(/[\p{P}\p{Z}\s]/gu, '').toLowerCase();
export function distinct(lines, held = []) {
  const seen = new Set(held.flatMap(segment).map(key));
  return lines.flatMap(segment).filter(s => {
    const id = key(s);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function describe(lines, vocab) {
  const text = lines.join('\n');
  const { meta } = extractFeatures(lines, vocab);
  const terms = (label, words) => {
    const hits = words.map(w => [w, countOccurrences(text,w).length]).filter(([,n]) => n)
      .sort((a,b) => b[1]-a[1]).slice(0,4);
    return label + (hits.map(([w,n]) => w+'×'+n).join('、') || '未见');
  };
  return [meta.sentences+'句'+meta.chars+'字', '平均句长'+meta.avgLenRaw.toFixed(1)+'字',
    terms('标点', ['？','?','！','!','…','。']), terms('自称',vocab.selfRef),
    terms('称谓',vocab.address), terms('口头禅',vocab.catchphrase),
    terms('用词',[...WENYAN,...COARSE,...MODALS]), terms('句式',['难道','岂','莫非','要是','倘若','能否','请'])].join(' · ');
}

// 不向分类器传入待测角色名。仅在排序结束后对照身份。
export function reviewVoice(cast, world, actor, probeLines, prior = [], addressed = null) {
  const cards = cast.map(c => resolveCard(c,world));
  const vocab = buildVocabulary(cards);
  const clean = distinct(probeLines);
  const probe = extractFeatures(clean,vocab);
  const hits = probeLines.flatMap(s => checkConstraints(s,resolveCard(actor,world),addressed));
  const evidence = ['待测 · '+describe(clean,vocab)];
  const refs = cast.map(c => {
    const raw = c.worldRules?.[world]?.references ?? [];
    const lines = distinct(raw, clean);
    return { id:c.id, name:c.name, lines, removed:raw.flatMap(segment).length-lines.length,
      ...extractFeatures(lines,vocab) };
  });
  const own = refs.find(r => r.id === actor.id);
  const eligible = refs.filter(r => hasEnoughSample(r.meta));
  const removed = refs.reduce((n,r) => n+r.removed,0);
  if (own?.lines.length) evidence.push('本人参考 · '+describe(own.lines,vocab));
  if (removed) evidence.push('参考库已排除重复或与待测相同的句子共 '+removed+' 句。');
  const earlier = distinct(prior,clean);
  const prev = extractFeatures(earlier,vocab);
  const enough = hasEnoughSample(probe.meta);
  const drift = enough && hasEnoughSample(prev.meta) && distance(probe.features,prev.features) >= SEPARATION_THRESHOLD;
  if (drift) evidence.push('前段 · '+describe(earlier,vocab));
  let result = null, title;
  if (!enough) title = '待测样本不足，至少需要 2 句、20 字';
  else if (!eligible.includes(own) || eligible.length < 2)
    title = '参考样本不足，本人及至少一名对照角色各需 2 句、20 字';
  else {
    result = blindTest(probe.features,eligible);
    const guess = result.guess;
    if (!guess) title = '分不开 · '+result.reason;
    else if (guess.id !== actor.id) {
      title = '可能串音 · 更像'+guess.name;
      evidence.push(guess.name+'参考 · '+describe(refs.find(r => r.id === guess.id).lines,vocab));
    } else title = '参考盲测更接近'+guess.name;
  }
  if (drift) title += ' · 与前段相比可能漂移';
  else if (!hasEnoughSample(prev.meta)) evidence.push('前段独立样本不足，暂不判断漂移。');
  return { title, evidence, hits, result, drift, removed };
}
