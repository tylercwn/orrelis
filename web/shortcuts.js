/* Shortcuts blocks on the grid: your own buttons for websites, files, apps, commands, Mac Shortcuts, text and chats. */
const Shortcuts = (() => {
  const CHIPW = 118, CHIPH = 34, SPACE = 5, HEAD = 18;
  const TYPES = [['web', 'Website'], ['path', 'File or folder'], ['app', 'App'], ['cmd', 'Command'], ['mac', 'Mac Shortcut'], ['text', 'Copy text'], ['chat', 'Claude chat']];
  const PATHS = {
    web: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2.200 2.200 2.200 9.800 0 12M8 2c-2.200 2.200-2.200 9.800 0 12"/>',
    path: '<path d="M2 4.500h4.200l1.500 1.600H14v6.400H2z"/>',
    app: '<rect x="2.500" y="2.500" width="4.500" height="4.500" rx="1.200"/><rect x="9" y="2.500" width="4.500" height="4.500" rx="1.200"/><rect x="2.500" y="9" width="4.500" height="4.500" rx="1.200"/><rect x="9" y="9" width="4.500" height="4.500" rx="1.200"/>',
    cmd: '<path d="M3 4.500 6.500 8 3 11.500M8.500 11.500H13"/>',
    mac: '<rect x="2.500" y="2.500" width="7.500" height="7.500" rx="2"/><rect x="6" y="6" width="7.500" height="7.500" rx="2"/>',
    text: '<path d="M3 4h10M3 8h10M3 12h6"/>',
    chat: '<path d="M2.500 3h11v8H7.500L4.500 13.500V11h-2z"/>',
  };
  const OPEN_WITH = { path: [['', 'Its usual app'], ['reveal', 'Show it in Finder'], ['iterm', 'iTerm, in that folder'], ['code', 'VS Code']] };
  const QUICK = {
    web: [['OpenRouter', 'https://openrouter.ai/settings/credits'], ['Claude', 'https://claude.ai'], ['GitHub', 'https://github.com']],
    cmd: [['Claude Code version', 'claude --version']],
  };
  const KNOWN = { 'openrouter.ai': 'OpenRouter', 'claude.ai': 'Claude', 'github.com': 'GitHub' };
  const icon = t => `<i class="li k-${t}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[t]}</svg></i>`;

  let lists = { apps: [], profiles: [], mac: [] }, block = null, editing = null, draft = {}, named = false;

  const hostOf = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return u; } };
  /* a bare address gets http for your own machines and https for everything else */
  const address = t => /^(https?|mailto|obsidian|vnc|smb):/i.test(t) ? t : (/^(\d{1,3}\.){3}\d{1,3}|\.local\b|^localhost/.test(t) ? 'http://' : 'https://') + t;

  /* what a pasted line most likely is */
  function detect(value) {
    const t = value.trim();
    if (/^(https?|mailto|obsidian|vnc|smb):/i.test(t)) return ['web', t];
    if (/^(\/|~\/)/.test(t)) return /\.app\/?$/.test(t) ? ['app', t.replace(/\/$/, '')] : ['path', t];
    if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(t) && !/\.(py|sh|js|md|txt|json|command)$/i.test(t)) return ['web', address(t)];
    return ['cmd', t];
  }
  function suggest(d) {
    if (!d.target) return '';
    if (d.type === 'web') { const h = hostOf(address(d.target)); return KNOWN[h] || (/^\d/.test(h) ? h : h.split('.')[0].replace(/^./, c => c.toUpperCase())); }
    if (d.type === 'path' || d.type === 'app') return tail(d.target.replace(/\/$/, '')).replace(/\.app$/, '');
    if (d.type === 'chat') return thing(d.target)?.name || '';
    return d.target.trim().slice(0, 28);
  }
  function sub(l) {
    if (l.type === 'web') return l.via === 'safari' ? 'Safari' : l.via ? `Chrome: ${l.viaName || l.via}` : hostOf(l.target);
    if (l.type === 'path') return (OPEN_WITH.path.find(o => o[0] === (l.via || ''))?.[0] ? OPEN_WITH.path.find(o => o[0] === l.via)[1] : l.target);
    if (l.type === 'cmd') return l.run ? l.target : `${l.target} ⏎`;
    return { app: 'App', mac: 'Mac Shortcut', text: 'Copies text', chat: 'Claude chat' }[l.type];
  }

  /* ----- the block itself ----- */
  function html(it) {
    const title = it.name || 'Shortcuts';
    const chips = (it.list || []).map(l => `<button type="button" class="lk" data-link="${l.id}" title="${esc(`${l.name}: ${l.type === 'text' ? 'copies text' : l.type === 'chat' ? 'opens the chat' : l.target}`)}">${icon(l.type)}<span><b>${esc(l.name)}</b><small>${esc(sub(l))}</small></span></button>`).join('');
    const tools = arranging ? `<button type="button" data-desk="menu" aria-label="Block options">⋯</button><button type="button" data-desk="remove" aria-label="Delete block ${esc(title)}">×</button>` : '';
    return `<section class="fb links" data-item="${it.id}" ${arranging ? 'tabindex="0"' : ''} aria-label="Shortcuts block ${esc(title)}" style="${at(it)}"><header><b class="clip">${esc(title)}</b>${tools}</header><div class="lks">${chips}<button type="button" class="lk add" data-desk="addlink">＋ Add shortcut</button></div>${arranging ? '<i class="rs" title="Drag to make it wider or narrower"></i>' : ''}</section>`;
  }
  /* how many grid rows it needs: the block grows as you add buttons */
  function height(it, w = it.w) {
    const box = $('.desk'), col = box ? (box.clientWidth - (desk.cols - 1) * GAP) / desk.cols : 100;
    const per = Math.max(1, Math.floor((w * col + (w - 1) * GAP + SPACE) / (CHIPW + SPACE)));
    const rows = Math.ceil(((it.list?.length || 0) + 1) / per), px = HEAD + rows * CHIPH + (rows - 1) * SPACE;
    return clamp(Math.ceil((px + GAP) / (rowH() + GAP)), 1, 24);
  }
  const fit = it => { it.h = height(it); settle(desk.items, it); };
  const find = id => desk.items.find(i => i.id === id);
  const change = (id, fn) => deskChange(() => { const it = find(id); fn(it); fit(it); });

  /* how many columns you can see without scrolling sideways */
  const inView = () => { const px = $('#grid').clientWidth - 48; return px > 0 ? clamp(Math.floor((px + GAP) / (132 + GAP)), 1, desk.cols) : Math.min(4, desk.cols); };
  function addBlock() {
    const id = newId();
    deskChange(() => desk.items.push({ id, kind: 'links', name: 'Shortcuts', list: [], ...freeSpot(desk.items, Math.min(4, inView()), 1) }));
    document.querySelector(`.fb[data-item="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  /* ----- pressing a button ----- */
  function open(l) {
    if (l.type === 'chat') return thing(l.target) ? openThing(l.target) : toast('That chat is not there any more.');
    if (l.type === 'text') { host({ op: 'copy', text: l.target }); return toast('Copied.'); }
    host({ op: 'shortcut', type: l.type, target: l.target, via: l.via || '', copy: l.copy || '', folder: l.folder || '', run: !!l.run });
    if (l.copy) toast('Copied to the clipboard, ready to paste.');
  }
  function click(blockId, id) { const l = find(blockId).list.find(x => x.id === id); if (l) arranging ? add(blockId, l) : open(l); }
  const remove = (blockId, id) => { change(blockId, it => { it.list = it.list.filter(l => l.id !== id); }); toast('Removed. Press Edit, then Undo, to bring it back.'); };

  function menu(it, id) {
    const i = it.list.findIndex(l => l.id === id), l = it.list[i];
    const move = d => change(it.id, b => { const [m] = b.list.splice(i, 1); b.list.splice(i + d, 0, m); });
    if (l) return [['Open', () => open(l)], ['Edit', () => add(it.id, l)], ...(i ? [['Move earlier', () => move(-1)]] : []), ...(i < it.list.length - 1 ? [['Move later', () => move(1)]] : []), ['Remove', () => remove(it.id, id)]];
    return [['Add shortcut', () => add(it.id)], ['Rename block', () => askName(it.name || 'Shortcuts', v => change(it.id, b => { b.name = v; }))],
      ['Duplicate block', () => deskChange(() => desk.items.push({ ...JSON.parse(JSON.stringify(it)), id: newId(), ...freeSpot(desk.items, it.w, it.h) }))], ['Delete block', () => deskRemove(it)]];
  }

  /* ----- the "Add a shortcut" window ----- */
  const options = (list, chosen) => list.map(([v, n]) => `<option value="${esc(v)}" ${v === (chosen || '') ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const quick = type => QUICK[type] ? `<div class="quick"><span class="soft small">Quick picks</span>${QUICK[type].map(([n], i) => `<button type="button" data-quick="${i}">${esc(n)}</button>`).join('')}</div>` : '';
  const withChoose = (key, value, hint) => `<span class="withbtn"><input class="field" data-k="${key}" value="${esc(value || '')}" placeholder="${hint}" spellcheck="false"><button type="button" class="plain" data-choose="${key}">Choose…</button></span>`;

  function chats(q) {
    const ok = s => !q || s.toLowerCase().includes(q);
    const row = (ref, name, meta) => `<button type="button" data-ref="${esc(ref)}" aria-pressed="${draft.target === ref}"><span class="clip">${esc(name)}</span><span class="soft small clip">${esc(meta)}</span></button>`;
    return [...projects.filter(p => ok(p.name)).slice(0, 8).map(p => row('P:' + p.name, p.name, 'Project')), ...[...ALL].sort(SORTS.recent).filter(c => ok(c.t)).slice(0, 20).map(c => row(c.id, c.t, tail(c.f)))].join('') || '<p class="soft small">Nothing with that name</p>';
  }
  function fields() {
    const d = draft;
    if (d.type === 'web') {
      const browsers = [['', 'Your usual browser'], ['safari', 'Safari'], ...lists.profiles.map(p => [p.id, `Chrome: ${p.name}${p.email ? ` (${p.email})` : ''}`])];
      if (d.via && !browsers.some(o => o[0] === d.via)) browsers.push([d.via, `Chrome: ${d.viaName || d.via}`]);
      return `<label>Web address<input class="field" data-k="target" value="${esc(d.target || '')}" placeholder="openrouter.ai" spellcheck="false"></label>${quick('web')}
        <label>Open it in<select class="field" data-k="via">${options(browsers, d.via)}</select></label>
        <p class="soft small">Two accounts on one site? Add two shortcuts and give each its own Chrome profile. Sign in once in each and let Chrome save the password. This app never keeps passwords.</p>
        <label>Also copy this when it opens (optional)<input class="field" data-k="copy" value="${esc(d.copy || '')}" placeholder="Your sign-in email. Never a password."></label>`;
    }
    if (d.type === 'path') return `<label>File or folder${withChoose('target', d.target, '~/Documents/…')}</label><label>Open with<select class="field" data-k="via">${options(OPEN_WITH.path, d.via)}</select></label>`;
    if (d.type === 'app') return `<label>App<select class="field" data-k="target">${options([['', 'Choose an app'], ...lists.apps.map(a => [a.path, a.name])], d.target)}</select></label>`;
    if (d.type === 'cmd') return `<label>Terminal command<input class="field" data-k="target" value="${esc(d.target || '')}" placeholder="ssh you@your-server" spellcheck="false"></label>${quick('cmd')}
      <label>Run it in this folder (optional)${withChoose('folder', d.folder, 'Anywhere')}</label>
      <label class="tick"><input type="checkbox" data-k="run" ${d.run ? 'checked' : ''}><span>Run it straight away<small class="soft">Off: it is typed into iTerm and waits for you to press Return.</small></span></label>`;
    if (d.type === 'mac') return `<label>Mac Shortcut<select class="field" data-k="target">${options([['', 'Choose one'], ...lists.mac.map(n => [n, n])], d.target)}</select></label><p class="soft small">These come from the Shortcuts app, so anything you can build there works here.</p>`;
    if (d.type === 'text') return `<label>Text to copy<textarea data-k="target" rows="3" placeholder="An email address, a reply, a prompt…">${esc(d.target || '')}</textarea></label><p class="soft small">Pressing the button copies it. Do not keep passwords here.</p>`;
    return `<input class="field" id="scFind" placeholder="Search projects and chats" aria-label="Search projects and chats"><div class="pick" id="scChats">${chats('')}</div>`;
  }
  function paint() {
    $('#scTypes').innerHTML = TYPES.map(([k, n]) => `<button type="button" data-type="${k}" aria-pressed="${draft.type === k}">${icon(k)}<span>${n}</span></button>`).join('');
    $('#scFields').innerHTML = fields();
  }
  const rename = () => { if (!named) $('#scName').value = suggest(draft); };

  function add(blockId, existing) {
    block = blockId; editing = existing || null; named = !!existing;
    draft = existing ? { ...existing } : { type: 'web' };
    $('#scTitle').textContent = existing ? 'Edit shortcut' : 'Add a shortcut';
    $('#scPasteRow').hidden = !!existing; $('#scPaste').value = '';
    $('#scName').value = existing?.name || '';
    $('#scRemove').hidden = !existing; $('#scSave').textContent = existing ? 'Save' : 'Add';
    paint(); $('#dlgShortcut').showModal();
    host({ op: 'lists' });
    (existing ? $('#scName') : $('#scPaste')).focus();
  }
  function commit() {
    let target = (draft.target || '').trim();
    if (!target) return toast('Fill in what it should open first.');
    if (draft.type === 'web') target = address(target);
    const item = { id: editing?.id || newId(), type: draft.type, target, name: $('#scName').value.trim() || suggest({ ...draft, target }) };
    const keep = { web: ['via', 'viaName', 'copy'], path: ['via'], cmd: ['folder', 'run'] }[draft.type] || [];
    for (const k of keep) if (draft[k]) item[k] = draft[k];
    change(block, it => { it.list = editing ? it.list.map(l => l.id === item.id ? item : l) : [...(it.list || []), item]; });
    $('#dlgShortcut').close();
  }

  const dlg = $('#dlgShortcut');
  dlg.addEventListener('input', e => {
    if (e.target.id === 'scName') { named = !!e.target.value; return; }
    if (e.target.id === 'scFind') { $('#scChats').innerHTML = chats(e.target.value.trim().toLowerCase()); return; }
    if (e.target.id === 'scPaste') { const [type, target] = detect(e.target.value); if (!target) return; draft = { type, target }; rename(); return paint(); }
    const k = e.target.dataset.k; if (!k) return;
    draft[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'via' && draft.type === 'web') draft.viaName = lists.profiles.find(p => p.id === draft.via)?.name || '';
    if (k === 'target') rename();
  });
  dlg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.type) { draft = { type: b.dataset.type }; rename(); paint(); }
    else if (b.dataset.quick) { const [n, target] = QUICK[draft.type][+b.dataset.quick]; draft.target = target; named = true; $('#scName').value = n; paint(); }
    else if (b.dataset.choose) host({ op: 'choose', field: b.dataset.choose });
    else if (b.dataset.ref) { draft.target = b.dataset.ref; rename(); b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    else if (b.id === 'scSave') commit();
    else if (b.id === 'scRemove') { dlg.close(); remove(block, editing.id); }
  });
  dlg.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); commit(); } });

  return {
    html, height, menu, click, add, addBlock,
    /* the Mac side answers with your apps, profiles and Mac Shortcuts */
    lists(found) { lists = found; if (dlg.open && ['web', 'app', 'mac'].includes(draft.type)) $('#scFields').innerHTML = fields(); },
    chose(path, key) { draft[key] = path; if (key === 'target') rename(); $('#scFields').innerHTML = fields(); },
  };
})();
