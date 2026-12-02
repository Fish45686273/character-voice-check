// 中文正文的说话人归属没有可靠的通用解法。
// 这里只认三种明确标记，其余一律返回 unassigned 交作者指派——猜错会让整份报告失真。

const SAY = '(?:说道|问道|答道|笑道|冷笑道|开口道|道|说)';
const QUOTE = '[“"]([^”"]+)[”"]';

const BEFORE = new RegExp(`^(.{1,10}?)${SAY}\\s*[：:]\\s*${QUOTE}`);
const AFTER = new RegExp(`${QUOTE}\\s*(.{1,10}?)${SAY}`);
const SCRIPT = /^([^\s：:，。]{1,10})[：:]\s*(.+)$/;

export const PARSE_PATTERNS = [
  '陈九道："台词。"',
  '"台词。"陈九说。',
  '陈九：台词',
];

function clean(name) {
  return String(name ?? '').replace(/^[，。、\s]+|[，。、\s]+$/g, '').trim();
}

export function parseProse(text, knownNames = null) {
  const assigned = [];
  const unassigned = [];
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const accept = (speaker, dialogue, raw) => {
    const name = clean(speaker);
    if (!name || !dialogue?.trim()) return false;
    if (knownNames && knownNames.length && !knownNames.includes(name)) return false;
    assigned.push({ speaker: name, dialogue: dialogue.trim(), raw });
    return true;
  };

  for (const line of lines) {
    let m = line.match(BEFORE);
    if (m && accept(m[1], m[2], line)) continue;

    m = line.match(AFTER);
    if (m && accept(m[2], m[1], line)) continue;

    m = line.match(SCRIPT);
    if (m && accept(m[1], m[2].replace(/^[“"]|[”"]$/g, ''), line)) continue;

    unassigned.push({ text: line });
  }

  return { assigned, unassigned };
}