export const emptyBook = () => ({ revision: 0, main: [], alt: null, undo: [], log: [] });
const line = book => book.alt ?? book.main;
export function storyView(book) {
  return { revision: book.revision, parallel: !!book.alt, events: line(book), main: book.main, base: book.alt ? book.base : null,
    canUndo: book.alt ? book.alt.length > book.base : !!book.undo.length, log: book.log.slice(-20) };
}

// 静态演示在副本上执行，与服务端一致地按照当前路径投影。
export function changeStory(book, scene, characters, data, id) {
  function require(valid) { if (!valid) throw new Error('场景或剧情已变化，或操作无效'); }
  require(scene.id === data.sceneId && scene.worldId === data.worldId && book.revision === data.revision &&
    JSON.stringify(scene.participants) === JSON.stringify(data.participants));
  const events = line(book);
  const old = events.at(-1)?.id;
  const parallel = !!book.alt;
  const { op, actor, rows, source = null, effects = [], witnesses = scene.participants } = data;
  switch (op) {
    case 'accept': {
      require(witnesses.every(w => scene.participants.includes(w) && characters.some(c => c.id === w)));
      require(!actor || witnesses.includes(actor) || (data.authored && actor === scene.authorAs && !scene.participants.includes(actor)));
      require(rows.length && rows.length <= 2 && rows.every(m => ['action','dialogue'].includes(m.kind) && m.content.trim()));
      require(!source || events.some(e => e.id === source && e.witnesses.includes(actor)));
      require(effects.every(e => witnesses.includes(e.owner) && e.value.trim() &&
        (!e.target || (e.target !== e.owner && witnesses.includes(e.target)))));
      if (!parallel) book.undo.push(null);
      events.push({ id, sceneId: scene.id, title: scene.title, actor,
        speaker: characters.find(c => c.id === actor)?.name ?? '作者',
        rows: rows.map(({kind,content}) => ({kind,content})), witnesses, effects, source, at: Date.now() });
      break;
    }
    case 'fork': {
      require(!parallel);
      const end = data.before ? events.findIndex(e => e.id === data.before && e.sceneId === scene.id) : events.length;
      require(end >= 0);
      book.alt = events.slice(0, end);
      book.base = end;
      break;
    }
    case 'promote':
      require(parallel && events.length > book.base);
      book.undo.push(book.main);
      book.main = events;
      book.alt = null;
      break;
    case 'discard':
      require(parallel);
      book.alt = null;
      break;
    case 'undo':
      if (parallel) {
        require(events.length > book.base);
        events.pop();
      } else {
        require(book.undo.length);
        const prior = book.undo.pop();
        if (prior) book.main = prior;
        else events.pop();
      }
      break;
    default: throw new Error('未知操作');
  }
  book.log.push({ op, old, new: line(book).at(-1)?.id, parallel, at: Date.now() });
  book.revision++;
  return storyView(book);
}

export function eventMessages(story, sceneId) {
  return story.events.filter(e => e.sceneId === sceneId).flatMap(e => e.rows.map((m, index) =>
    ({ ...m, id: e.id+'-'+index, eventId: e.id, actor: e.actor, sceneId, speaker: e.speaker, witnesses: e.witnesses, createdAt: e.at })));
}
