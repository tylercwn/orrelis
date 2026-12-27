/* ---------- When a folder gets a new path, everything arranged for the old one follows it: pins, stars, tiles, names, open chats ---------- */
const Rehome = (() => {
  const KEYS = ['tree', 'desk', 'stars', 'foldersubjects', 'session', 'sidebar', 'projectProfile', 'phonePins'];
  const under = (s, from, to) => s === from || s.startsWith(from + '/') ? to + s.slice(from.length) : null;
  /* 'd:' marks a folder and 'dir:' its page; the rest is its path, short or in full */
  function path(s, m) {
    const [, mark, rest] = s.match(/^((?:dir:)?(?:d:)?)([^]*)$/), to = under(rest, m.f, m.t) ?? under(rest, m.from, m.to);
    return to === null ? s : mark + to;
  }
  function walk(o, swap, seen) {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    for (const k of Object.keys(o)) {
      const v = o[k], key = Array.isArray(o) ? k : swap(k);
      const now = typeof v === 'string' ? swap(v) : v;
      if (key !== k) { delete o[k]; if (!(key in o)) o[key] = now; } else if (now !== v) o[k] = now;
      walk(now, swap, seen);
    }
  }
  const every = (roots, swap) => { const seen = new WeakSet(); for (const r of roots) if (r) walk(r, swap, seen); };
  const chosen = roots => roots.flatMap(r => r && KEYS.some(k => k in r) ? KEYS.map(k => r[k]) : [r]); /* of everything saved, only what holds folders */
  const last = p => p.split('/').pop().trim();
  return {
    KEYS, path,
    all(roots, m) { every(chosen(roots), s => path(s, m)); },
    /* a project is named after its folder, so a pinned project follows the new name once nothing is left under the old one */
    projects(roots, moves, list) {
      let any = false;
      for (const m of moves) {
        const a = last(m.f), b = last(m.t), named = n => list.some(p => p.name === n);
        if (a === b || named(a) || !named(b)) continue;
        any = true;
        every(chosen(roots), s => s === 'P:' + a ? 'P:' + b : s);
        for (const r of roots) { const own = r?.projectProfile; if (own && a in own) { own[b] ??= own[a]; delete own[a]; } }
      }
      return any;
    },
  };
})();
if (typeof module !== 'undefined') module.exports = Rehome;
