/** Keep commands literal even when they contain Markdown fences themselves. */
export function commandBlock(command) {
  const longest = Math.max(0, ...Array.from(command.matchAll(/`+/g), match => match[0].length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${command}\n${fence}`;
}

/** Adapt known historical audit messages without modifying their stored bodies. */
export function formatLegacyCommandNote(note) {
  const automatic = note.author === 'codex'
    && /^(Codex tool permission automatically approved using the (?:project|card) setting\.)\r?\n([\s\S]+)$/.exec(note.body);
  const remembered = ['codex', 'user'].includes(note.author)
    && /^(Codex command approved (?:using remembered approval for this project and folder\.|and remembered for this project and folder across runs and restarts\.)\r?\nFolder: [^\r\n]+)\r?\n([\s\S]+)$/.exec(note.body);
  const pending = note.author === 'codex'
    && /^(Codex needs approval: [^\r\n]+)\r?\n([\s\S]+)$/.exec(note.body);
  const match = automatic || remembered || pending;
  if (!match) return note;
  const [, heading, details] = match;
  // New messages already have an explicit fence. Never wrap them a second time.
  if (/^\s*(?:`{3,}|~{3,})[^\r\n]*\r?\n/.test(details)) return note;
  return { ...note, body: `${heading}\n\n${commandBlock(details)}` };
}
