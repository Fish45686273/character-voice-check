// 每次只选一人。优先回应点名，其次考虑目标和近期发言量。
export function chooseSpeaker(cast, history, scene) {
  const recent = history.filter(m => ['dialogue', 'action'].includes(m.kind)).slice(-6);
  const last = recent.at(-1);
  const score = c => (last?.content.includes(c.name) && (!last.witnesses || last.witnesses.includes(c.id)) ? 12 : 0)
    + (scene.goals?.[c.id]?.trim() ? 2 : 0)
    - recent.filter(m => m.speaker === c.name).length
    - (last?.speaker === c.name ? 20 : 0);
  return cast.filter(c => c.id !== scene.authorAs).sort((a,b) => score(b) - score(a))[0];
}

export function splitTurn(text, speaker) {
  const match = text.trim().match(/^[（(]([^）)]*)[）)]\s*([\s\S]*)$/);
  return [['action', match?.[1]], ['dialogue', match ? match[2] : text]]
    .filter(([, value]) => value?.trim())
    .map(([kind, value]) => ({ speaker, kind, content: value.trim() }));
}
