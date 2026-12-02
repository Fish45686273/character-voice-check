const ENDERS = '。！？!?';
const ELLIPSIS = '…';
const PAIRS = { '“': '”', '「': '」', '『': '』', '（': '）', '(': ')' };
const PUNCT = /[\s。！？!?，,、；;：:…—－\-·「」『』“”"'（）()《》〈〉【】\[\]]/g;

export function segment(text) {
  const src = String(text ?? '');
  const out = [];
  const stack = [];
  let buf = '';

  const flush = () => {
    const s = buf.trim();
    if (s) out.push(s);
    buf = '';
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    buf += ch;

    if (PAIRS[ch]) { stack.push(PAIRS[ch]); continue; }
    if (stack.length && ch === stack[stack.length - 1]) { stack.pop(); continue; }
    if (stack.length) continue;

    if (ch === ELLIPSIS) {
      while (src[i + 1] === ELLIPSIS) buf += src[++i];
      flush();
      continue;
    }
    if (ENDERS.includes(ch)) flush();
  }
  flush();
  return out;
}

// 句长按汉字计，排除标点与空白，供指纹与句长约束共用同一口径
export function sentenceLength(s) {
  return String(s ?? '').replace(PUNCT, '').length;
}

export function countOccurrences(text, needle) {
  if (!needle) return [];
  const idx = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at === -1) break;
    idx.push(at);
    from = at + needle.length;
  }
  return idx;
}