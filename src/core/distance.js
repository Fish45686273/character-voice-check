const BASE_WEIGHTS = {
  avgLen: 1.2,
  lenSpread: 0.6,
  questionRate: 1.0,
  exclaimRate: 1.0,
  ellipsisRate: 0.8,
  wenyan: 1.5,
  coarse: 1.5,
};

const PREFIX_WEIGHTS = { 'cp:': 2.0, 'sr:': 1.8, 'ad:': 1.2, 'mp:': 0.8 };

// 经验值，需用真实语料校准。设置页可实时调整，界面必须把它当可调参数呈现。
export const DEFAULT_SEPARATION = 0.12;
export const DEFAULT_CONFIDENCE = 0.15;
export let SEPARATION_THRESHOLD = DEFAULT_SEPARATION;
export let CONFIDENCE_THRESHOLD = DEFAULT_CONFIDENCE;

export function setThresholds({ separation, confidence } = {}) {
  if (Number.isFinite(separation)) SEPARATION_THRESHOLD = separation;
  if (Number.isFinite(confidence)) CONFIDENCE_THRESHOLD = confidence;
}

function weightOf(key) {
  if (key in BASE_WEIGHTS) return BASE_WEIGHTS[key];
  const prefix = key.slice(0, 3);
  return PREFIX_WEIGHTS[prefix] ?? 1;
}

export function distance(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let sum = 0;
  let wsum = 0;
  for (const k of keys) {
    const w = weightOf(k);
    const d = (a[k] ?? 0) - (b[k] ?? 0);
    sum += w * d * d;
    wsum += w;
  }
  return wsum ? Math.sqrt(sum / wsum) : 0;
}

export function rank(features, fingerprints) {
  return fingerprints
    .map((fp) => ({ id: fp.id, name: fp.name, d: distance(features, fp.features) }))
    .sort((x, y) => x.d - y.d || x.name.localeCompare(y.name));
}

export function blindTest(features, fingerprints) {
  if (!fingerprints.length) {
    return { status: 'empty', ranked: [], guess: null, confidence: 0, inseparable: false };
  }
  const ranked = rank(features, fingerprints);
  const first = ranked[0];
  const second = ranked[1];

  if (!second) {
    return { status: 'ok', ranked, guess: first, confidence: 1, inseparable: false };
  }

  const confidence = second.d > 0 ? (second.d - first.d) / second.d : 0;

  // 判据是"两个候选角色本身分不分得开"，不是"片段离最近角色有多近"。
  // 片段离某角色很近恰恰说明匹配得好，不能反过来当作分不开。
  const byId = new Map(fingerprints.map((fp) => [fp.id, fp]));
  const mutual = distance(byId.get(first.id).features, byId.get(second.id).features);
  const inseparable = mutual < SEPARATION_THRESHOLD || confidence < CONFIDENCE_THRESHOLD;

  return {
    status: 'ok',
    ranked,
    guess: inseparable ? null : first,
    confidence: Math.max(0, Math.min(1, confidence)),
    inseparable,
    mutual,
    reason: inseparable
      ? (mutual < SEPARATION_THRESHOLD
          ? `${first.name}与${second.name}指纹距离过近`
          : '与次近角色差距不足')
      : null,
  };
}

export function pairMatrix(fingerprints) {
  const pairs = [];
  for (let i = 0; i < fingerprints.length; i++) {
    for (let j = i + 1; j < fingerprints.length; j++) {
      const d = distance(fingerprints[i].features, fingerprints[j].features);
      pairs.push({
        a: fingerprints[i].name,
        b: fingerprints[j].name,
        aId: fingerprints[i].id,
        bId: fingerprints[j].id,
        d,
        inseparable: d < SEPARATION_THRESHOLD,
      });
    }
  }
  pairs.sort((x, y) => x.d - y.d);
  return { pairs, top: pairs.slice(0, 3) };
}

export function matrixGrid(fingerprints) {
  return fingerprints.map((row) =>
    fingerprints.map((col) => (row.id === col.id ? 0 : distance(row.features, col.features)))
  );
}