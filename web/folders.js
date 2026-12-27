/* ---------- Your real folders: add, rename, relink and delete them from the graph or the grid ---------- */
const Folders = (() => {
  const NAMES = { add: 'Add folder', rename: 'Rename folder', relink: 'Relink folder', delete: 'Delete folder' };
  const el = k => $('#fd' + k), base = p => p.split('/').pop().trim() || p, up = p => p.slice(0, p.lastIndexOf('/')) || '/';
  const count = f => ALL.filter(c => inFolder(c, 'd:' + f)).length;
  let now = null, undoLabel = '', busy = false;

  /* the folder behind a graph dot, a grid tile or a project, which can have several */
  function pathsOf(ref) {
    if (ref.startsWith('d:')) { const p = NODES.get(ref)?.path ?? (ref.startsWith('d:+') ? null : ref.slice(2)); return p ? [p] : []; }
    return projectFor(ref)?.folders || [];
  }
  const undoItem = () => undoLabel ? [[esc(undoLabel), undo]] : [];
  function items(ref) {
    const list = pathsOf(ref); if (!list.length) return [];
    const go = what => () => open(what, list);
    return [['Add folder…', go('add')], ['Rename…', go('rename')], ['Relink…', go('relink')], ['Delete…', go('delete')], ...undoItem()];
  }
  function menu(id, x, y) {
    const n = NODES.get(id); if (!n) return;
    if (!n.path) return popMenu([['Only a label in the graph. Press Edit to change it', () => { S.sel = n.id; if (!editing) toggleEdit(); }], ...undoItem()], x, y);
    popMenu(n === ROOT ? [['Add folder…', () => open('add', [n.path])], ...undoItem()] : [...(n.lost ? [] : [['New chat here', () => { S.sel = n.id; openNew(); }]]), ['Open in Finder', () => host({ op: 'folder', path: n.path })], ['-'], ...items(id)], x, y);
  }
  const blank = (x, y) => popMenu([['Add folder…', () => add()], ...undoItem()], x, y);
  const add = () => { const n = S.view === 'graph' ? current() : null; open('add', [n?.path && !n.lost ? n.path : ROOT.path === '~' ? '~/Documents' : ROOT.path]); };

  function open(what, list) {
    now = { do: what, list, path: list[0], to: '', info: null };
    $('#fdTitle').textContent = NAMES[what];
    el('Which').innerHTML = list.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
    el('WhichRow').hidden = list.length < 2 || what === 'add';
    el('NameRow').hidden = !['add', 'rename'].includes(what);
    el('ToRow').hidden = !['add', 'relink'].includes(what);
    el('Have').hidden = what !== 'add';
    el('ToLabel').textContent = { add: 'Make it in', relink: 'The real folder' }[what] || '';
    el('Name').value = what === 'rename' ? base(now.path) : '';
    busy = false; said(''); look();
    if (!$('#dlgFolder').open) $('#dlgFolder').showModal();
    if (el('NameRow').hidden) el(what === 'delete' ? 'Cancel' : 'Pick').focus(); else { el('Name').focus(); el('Name').select(); }
  }
  function look() { now.info = null; paint(); host({ op: 'folderlook', do: now.do, path: now.path }); }
  const said = text => { el('No').textContent = text; el('No').hidden = !text; };
  const target = () => { const name = el('Name').value.trim(); return now.do === 'add' ? now.path + '/' + name : now.do === 'rename' ? up(now.path) + '/' + name : now.to; };

  function paint() {
    const { do: what, path, info } = now, n = count(path), name = el('Name').value.trim(), chats = n ? plural(n, 'chat') : '';
    const real = '<b>This changes the real folder on your Mac, not only Orrelis.</b>', from = `<span>${esc(path)}</span>`;
    const ready = what === 'delete' || (what === 'add' || what === 'rename' ? !!name : !!now.to);
    el('From').hidden = what === 'add' || now.list.length > 1; el('From').textContent = path;
    el('To').textContent = what === 'add' ? path : now.to || 'Nothing chosen yet';
    const lines = {
      add: [real, ready ? `<span>Makes a new, empty folder: ${esc(target())}</span>` : '<span>Makes a new, empty folder in the place shown above.</span>'],
      rename: [real, ready ? `<span>Its new path: ${esc(target())}</span>` : from],
      relink: ['<b>The files in your folders stay as they are.</b>', `<span>Orrelis will show ${chats ? 'the ' + chats : 'anything'} from ${esc(path)} in the folder you choose, and reopen ${n === 1 ? 'it' : 'them'} there.</span>`],
      delete: [real, `<span>It goes to the Bin${info?.items ? `, with the ${plural(info.items, 'item')} inside` : ''}. You can put it back from there.</span>`,
        chats ? `<span>Its ${chats} stay${n === 1 ? 's' : ''} in Orrelis, but can’t be reopened while the folder is gone.</span>` : ''],
    }[what];
    if (what === 'rename') lines.push(chats ? `<span>Its ${chats} follow${n === 1 ? 's' : ''} it. Scripts and shortcuts that use the old path will need changing.</span>` : '<span>Scripts and shortcuts that use the old path will need changing.</span>');
    if (info?.synced && what !== 'relink') lines.push('<span>This folder is synced, so it changes on your other devices too.</span>');
    if (info?.link && what !== 'relink' && what !== 'add') lines.push('<span>This is a link to a folder kept somewhere else. Only the link changes.</span>');
    el('Warn').innerHTML = lines.filter(Boolean).join('');
    el('Ok').disabled = busy || !info || !!info.no || !ready;
    if (info?.no) said(info.no);
  }

  function send(what = now.do, extra = {}) {
    busy = true; said(''); paint();
    host({ op: 'folderdo', do: what, path: now.path, name: el('Name').value.trim(), to: now.to, chats: [...new Set(ALL.filter(c => inFolder(c, 'd:' + now.path)).map(c => c.f))], ...extra });
  }
  function undo() { host({ op: 'folderdo', do: 'undo' }); }

  el('Form').addEventListener('submit', e => { e.preventDefault(); if (!el('Ok').disabled) send(); });
  el('Cancel').addEventListener('click', () => $('#dlgFolder').close());
  el('Name').addEventListener('input', () => { if (!now.info?.no) said(''); paint(); });
  el('Which').addEventListener('change', e => { now.path = e.target.value; now.to = ''; if (now.do === 'rename') el('Name').value = base(now.path); said(''); look(); });
  let picking = '';
  el('Pick').addEventListener('click', () => { picking = now.do; host({ op: 'folderpick', from: now.to || (now.do === 'add' ? now.path : up(now.path)), say: { add: 'Choose where the new folder goes', relink: 'Choose the real folder these chats belong to' }[now.do] }); });
  el('Have').addEventListener('click', () => { picking = 'show'; host({ op: 'folderpick', from: now.path, say: 'Choose a folder to show in Orrelis' }); });
  document.addEventListener('click', e => {
    const d = e.target.closest('[data-folderdo]')?.dataset, m = e.target.closest('[data-foldermenu]');
    if (d) open(d.folderdo, d.choices ? JSON.parse(d.choices) : [d.path]);
    if (m) { const r = m.getBoundingClientRect(); menu(m.dataset.foldermenu, r.left, r.bottom + 4); }
  });

  let place = null; /* what to show once the chats have been read again */
  return {
    items, menu, blank, add, open, undo,
    ready(info) { if (!now || info.do !== now.do || info.path !== now.path) return; now.info = info; paint(); },
    picked(path) {
      if (!$('#dlgFolder').open) return;
      if (picking === 'show') { now.path = path; return send('show'); }
      if (picking !== now.do) return;
      said(''); if (now.do === 'add') { now.path = path; look(); } else { now.to = path; paint(); }
    },
    done(r) {
      busy = false; undoLabel = r.undo;
      if (!r.ok) { if (r.do === 'undo' || !$('#dlgFolder').open) return toast(r.why); paint(); return said(r.why); }
      $('#dlgFolder').close();
      place = { do: r.do, path: r.now, pin: S.view === 'grid' && (r.do === 'add' || r.do === 'show') };
      toast({ add: `Made the folder ${base(r.now)}.`, show: `${base(r.now)} is in Orrelis now.`, rename: `Renamed to ${base(r.now)}.`, relink: `Relinked to ${r.now}.`, delete: `${base(r.path)} is in the Bin.`, undo: 'Undone.' }[r.do] + (r.undo ? ' Control-click any folder to undo.' : ''));
    },
    /* new folder news from the Mac, before the chats are updated: what moved since this window last heard */
    taken(f) {
      const moves = f.moves.slice(FOLDERS.moves.length), same = !moves.length && JSON.stringify(f.added) === JSON.stringify(FOLDERS.added);
      if (same) return null;
      FOLDERS.moves = f.moves; FOLDERS.added = f.added;
      return moves;
    },
    /* the chats have their new folders: carry over everything else, then redraw the map */
    settle(moves) {
      const live = [STATE, EDITS, SUB, STARS, desk, SIDE, PHONEPINS];
      for (const m of moves || []) {
        Rehome.all(live, m);
        for (const t of App.all()) if (t.cwd !== undefined) { t.cwd = Rehome.path(t.cwd, m); t.folder = Rehome.path(t.folder || '', m); }
        delete EDITS.name['d:' + m.t]; /* the graph shows the real name again */
      }
      if (moves?.length) {
        Rehome.projects(live, moves, projects);
        Object.assign(STATE, { tree: EDITS, foldersubjects: SUB, stars: STARS, sidebar: SIDE, phonePins: PHONEPINS }, desk ? { desk } : {});
        for (const k of Rehome.KEYS) if (STATE[k]) store.set(k, STATE[k]);
        store.set('foldersSeen', FOLDERS.moves.length);
      }
      regrow(id => (moves || []).reduce((s, m) => Rehome.path(s, m), id));
      if (desk) { const kept = desk.items.filter(i => isBlock(i) || thing(i.ref)); if (kept.length < desk.items.length) { desk.items = kept; store.set('desk', desk); } }
      if (!place) return;
      const p = place, id = 'd:' + p.path; place = null;
      if (p.pin && thing(id) && !desk.items.some(i => i.ref === id)) deskChange(() => desk.items.push({ id: newId(), kind: 'folder', ref: id, ...freeSpot(desk.items, 1, 1) }));
      if (S.view === 'graph' && !editing) requestAnimationFrame(() => { const n = NODES.get(id); if (n) openNode(n, 'jump'); else render(); });
      else if (S.view === 'grid') { drawGrid(); if (p.pin) [...document.querySelectorAll('#grid [data-item]')].at(-1)?.scrollIntoView({ block: 'nearest' }); }
    },
  };
})();

/* ⌘1 to ⌘5, from the Mac's View menu */
function goTab(n) { if (!document.querySelector('dialog[open]')) document.querySelectorAll('.switches [data-view]')[n - 1]?.click(); }
