const ensurePeriod = (s) => {
  const t = String(s ?? '').trim();
  if (!t) return '';
  return /[。！？…]$/.test(t) ? t : t + '。';
};

// 正文式：动作转叙述句，台词加引号。产出要能直接贴进小说，不是聊天记录。
export function renderProse(messages, opts = {}) {
  const { includeAction = true, includeNarration = true } = opts;
  const blocks = [];
  let current = null;

  for (const msg of messages ?? []) {
    if (!['action','dialogue','narration'].includes(msg.kind)) continue;
    if (msg.kind === 'action' && !includeAction) continue;
    if (msg.kind === 'narration' && !includeNarration) continue;

    if (!current || current.speaker !== msg.speaker) {
      current = { speaker: msg.speaker, lines: [] };
      blocks.push(current);
    }

    if (msg.kind === 'action') current.lines.push(`${msg.speaker}${ensurePeriod(msg.content)}`);
    else if (msg.kind === 'narration') current.lines.push(ensurePeriod(msg.content));
    else current.lines.push(`“${String(msg.content ?? '').trim()}”`);
  }

  return blocks.map((b) => b.lines.join('\n')).join('\n\n') + '\n';
}

export function renderPlainDialogue(messages) {
  return (messages ?? [])
    .filter((m) => m.kind === 'dialogue')
    .map((m) => `${m.speaker}：${m.content}`)
    .join('\n') + '\n';
}