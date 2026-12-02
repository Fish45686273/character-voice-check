import { segment, sentenceLength, countOccurrences } from './segment.js';

// 只检查角色卡里写死的明文规定。软性走偏（立场变软、对仇人客气）程序判断不了，不在此处假装能查。
export function checkConstraints(dialogue, card, addresseeName) {
  const text = String(dialogue ?? '');
  const hits = [];

  const collect = (type, label, words, allow, detail) => {
    for (const word of words ?? []) {
      if (!word) continue;
      for (const index of countOccurrences(text, word)) {
        hits.push({ type, label, fragment: word, index, allow: allow ?? [], detail });
      }
    }
  };

  collect(
    'self_reference', '自称违规',
    card.self_reference?.deny, card.self_reference?.allow,
    `只允许 ${(card.self_reference?.allow ?? []).join(' / ') || '（未设置）'}`
  );

  const addressEntry = addresseeName ? card.address?.[addresseeName] : null;
  if (addressEntry) {
    collect(
      'address', '称呼违规',
      addressEntry.deny, addressEntry.allow,
      `对${addresseeName}只允许 ${(addressEntry.allow ?? []).join(' / ') || '（未设置）'}`
    );
  }

  collect('register', '语域违规', card.register_deny, null, '属该角色禁用书面语');
  collect('knowledge', '知识边界', card.knowledge_deny, null, card.knowledge_notes || '超出该角色认知范围');

  const max = Number(card.max_sentence_len);
  if (Number.isFinite(max) && max > 0) {
    for (const sentence of segment(text)) {
      const len = sentenceLength(sentence);
      if (len > max) {
        hits.push({
          type: 'length', label: '句长超限', fragment: sentence,
          index: text.indexOf(sentence), allow: [`≤ ${max} 字`],
          detail: `${len} 字，超出上限 ${max} 字`,
        });
      }
    }
  }

  return hits.sort((a, b) => a.index - b.index);
}

// 弱提示，不是违规：口头禅缺席可能只是这几轮没到情绪点
export function catchphraseGap(recentDialogues, card, windowSize = 4) {
  const phrases = card.catchphrase ?? [];
  if (!phrases.length) return null;
  const recent = (recentDialogues ?? []).slice(-windowSize);
  if (recent.length < windowSize) return null;
  const hit = recent.some((line) => phrases.some((p) => line.includes(p)));
  return hit ? null : { windowSize, phrases };
}

export function summarize(hits, gap) {
  if (hits.length) return { level: 'violation', text: `⚠ ${hits.length} 处问题` };
  if (gap) return { level: 'hint', text: `⚠ 口头禅连续 ${gap.windowSize} 轮未出现` };
  return { level: 'pass', text: '✓ 通过' };
}