import { segment, sentenceLength, countOccurrences } from './segment.js';

// 语域与语气词用固定表，保证不同角色在同一口径下可比
export const WENYAN = ['然而', '倘若', '方才', '岂非', '甚是', '在下', '鄙人', '小女子', '敢问', '何故', '便是', '也罢', '冒昧', '阁下', '足下', '此间', '恕'];
export const COARSE = ['他娘的', '老子', '娘的', '混账', '狗东西', '放屁', '龟孙', '鸟事', '扯淡', '滚'];
export const MODALS = ['吧', '呢', '啊', '嘛', '罢', '呀', '哦', '嗯'];

const clamp01 = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const uniqSorted = (arr) => [...new Set(arr.filter(Boolean))].sort();

// 词表必须取本场所有角色的并集：若各用各的词表，特征维度不对齐，距离就没有意义
export function buildVocabulary(cards) {
  const selfRef = [];
  const address = [];
  const catchphrase = [];

  for (const card of cards) {
    selfRef.push(...(card.self_reference?.allow ?? []), ...(card.self_reference?.deny ?? []));
    for (const entry of Object.values(card.address ?? {})) {
      address.push(...(entry.allow ?? []), ...(entry.deny ?? []));
    }
    catchphrase.push(...(card.catchphrase ?? []));
  }
  return {
    selfRef: uniqSorted(selfRef),
    address: uniqSorted(address),
    catchphrase: uniqSorted(catchphrase),
  };
}

function proportions(counts, total) {
  if (!total) return counts.map(() => 0);
  return counts.map((c) => clamp01(c / total));
}

export function extractFeatures(dialogues, vocab) {
  const lines = (dialogues ?? []).filter((d) => typeof d === 'string' && d.trim());
  const sentences = lines.flatMap(segment);
  const chars = sentences.reduce((sum, s) => sum + sentenceLength(s), 0);
  const joined = lines.join('\n');
  const n = sentences.length;

  const lens = sentences.map(sentenceLength);
  const avg = n ? lens.reduce((a, b) => a + b, 0) / n : 0;
  const variance = n ? lens.reduce((a, b) => a + (b - avg) ** 2, 0) / n : 0;

  const f = {
    avgLen: clamp01(avg / 40),
    lenSpread: clamp01(Math.sqrt(variance) / 20),
    questionRate: clamp01(n ? (joined.match(/[？?]/g) ?? []).length / n : 0),
    exclaimRate: clamp01(n ? (joined.match(/[！!]/g) ?? []).length / n : 0),
    ellipsisRate: clamp01(n ? (joined.match(/…+/g) ?? []).length / n / 0.5 : 0),
  };

  const per100 = (count) => (chars ? (count / chars) * 100 : 0);

  f.wenyan = clamp01(per100(WENYAN.reduce((s, w) => s + countOccurrences(joined, w).length, 0)) / 5);
  f.coarse = clamp01(per100(COARSE.reduce((s, w) => s + countOccurrences(joined, w).length, 0)) / 5);

  const cpCounts = vocab.catchphrase.map((w) => countOccurrences(joined, w).length);
  vocab.catchphrase.forEach((w, i) => { f['cp:' + w] = clamp01(per100(cpCounts[i]) / 5); });

  const srCounts = vocab.selfRef.map((w) => countOccurrences(joined, w).length);
  const srProps = proportions(srCounts, srCounts.reduce((a, b) => a + b, 0));
  vocab.selfRef.forEach((w, i) => { f['sr:' + w] = srProps[i]; });

  const adCounts = vocab.address.map((w) => countOccurrences(joined, w).length);
  const adProps = proportions(adCounts, adCounts.reduce((a, b) => a + b, 0));
  vocab.address.forEach((w, i) => { f['ad:' + w] = adProps[i]; });

  const mpCounts = MODALS.map((w) => countOccurrences(joined, w).length);
  const mpProps = proportions(mpCounts, mpCounts.reduce((a, b) => a + b, 0));
  MODALS.forEach((w, i) => { f['mp:' + w] = mpProps[i]; });

  return { features: f, meta: { sentences: n, chars, avgLenRaw: avg } };
}

export const MIN_SAMPLE_CHARS = 20;

export function hasEnoughSample(meta) {
  return meta.chars >= MIN_SAMPLE_CHARS && meta.sentences >= 2;
}

// 供并排指纹表展示的人类可读行
export const FEATURE_ROWS = [
  { key: 'avgLen', label: '平均句长', format: (m) => `${m.avgLenRaw.toFixed(1)} 字` },
  { key: 'lenSpread', label: '句长离散', format: (f) => f.lenSpread.toFixed(2) },
  { key: 'questionRate', label: '问号率', format: (f) => f.questionRate.toFixed(2) },
  { key: 'exclaimRate', label: '感叹率', format: (f) => f.exclaimRate.toFixed(2) },
  { key: 'ellipsisRate', label: '省略号率', format: (f) => f.ellipsisRate.toFixed(2) },
  { key: 'wenyan', label: '文言词', format: (f) => f.wenyan.toFixed(2) },
  { key: 'coarse', label: '粗话词', format: (f) => f.coarse.toFixed(2) },
];