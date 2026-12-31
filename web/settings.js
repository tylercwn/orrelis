/* ---------- Settings, and adding setups ---------- */
const Settings = (() => {
  const dlg = $('#dlgLook');
  const options = (list, chosenValue) => list.map(([v, n]) => `<option value="${esc(v)}" ${v === chosenValue ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const tick = (key, label, help, on) => `<label class="tick"><input type="checkbox" data-pref="${key}" ${on ? 'checked' : ''}><span><b>${label}</b><span class="soft small">${help}</span></span></label>`;
  let editing = '';

  dlg.addEventListener('close', () => Phone.watch(false));
  function show(panel) {
    dlg.querySelectorAll('[data-panel]').forEach(s => s.hidden = s.dataset.panel !== panel);
    dlg.querySelectorAll('[data-go]').forEach(b => b.setAttribute('aria-current', b.dataset.go === panel));
    if (['updates', 'about'].includes(panel)) host({ op: 'updates' });
    Phone.watch(panel === 'phone');
    if (panel === 'setups') { paintAccount(); host({ op: 'account' }); }
  }
  function sub(which) {
    dlg.querySelectorAll('[data-subpanel]').forEach(s => s.hidden = s.dataset.subpanel !== which);
    dlg.querySelectorAll('[data-sub-go]').forEach(b => b.setAttribute('aria-pressed', b.dataset.subGo === which));
  }
  /* model and behaviour for the setup picked in the box above them */
  function paintModel() {
    if (!PROFILES.some(p => p.id === editing)) editing = chosen('');
    const d = store.get('defaults', {})[editing] || {}, claude = setupOf(editing)?.family === 'claude';
    const groups = ChatView.choices({ profile: editing });
    $('#mSetup').innerHTML = profileOptions(editing);
    $('#mModel').innerHTML = `<option value="">Usual (your own setting)</option>` + groups.map(([head, list]) => { const rows = options(list.map(([v, n, detail]) => [v, detail && (n.endsWith('slot') || setupOf(editing)?.server) ? `${n}: ${detail}` : n]), d.model || ''); return head ? `<optgroup label="${esc(head)}">${rows}</optgroup>` : rows; }).join('');
    $('#mEffort').innerHTML = options(ChatView.EFFORTS.map(([v, n]) => [v, v ? n : 'Usual (your own setting)']), d.effort || '');
    $('#mCompact').innerHTML = ChatView.sizeBox(d.compact || 0);
    $('#mUltraRow').hidden = !claude; $('#mUltra').checked = !!d.ultracode;
    $('#mMode').innerHTML = options(ChatView.MODES.map(([v, n, help]) => [v, `${n}: ${help}`]), store.get('mode', 'auto'));
    $('#mSend').value = prefs().send;
    $('#mNote').value = prefs().styleNote; $('#mNoteText').value = prefs().styleText; $('#mNoteRow').hidden = prefs().styleNote !== 'once';
    const rep = store.get('replacement', {});
    $('#mOnFail').value = prefs().onFail || 'ask';
    $('#mRepSetup').innerHTML = `<option value="">Most used, automatically</option>` + profileOptions(rep.profile || '');
    const known = PROFILES.some(p => p.id === rep.profile), rooms = known ? ChatView.choices({ profile: rep.profile }) : [];
    $('#mRepModel').innerHTML = known ? `<option value="">That setup’s own model</option>` + rooms.map(([head, list]) => { const rows = options(list.map(([v, n, detail]) => [v, n]), rep.model || ''); return head ? `<optgroup label="${esc(head)}">${rows}</optgroup>` : rows; }).join('') : `<option value="">Pick a setup first</option>`;
    $('#mRepModel').disabled = !known;
    $('#mUsual').textContent = editing === chosen('') ? 'New chats start with this setup.' : '';
    $('#mMakeUsual').hidden = editing === chosen('');
  }
  function paint() {
    const p = prefs();
    paintModel(); ChatView.paintSettings(); paintDots();
    $('#sOpen').innerHTML = tick('openChats', 'Always show open chats', 'Every chat you have open stays in Recents, even past the number above. Chats waiting for your answer always show.', p.openChats);
    $('#sRecent').value = SIDE.recent; $('#sWords').value = SIDE.words; $('#sTitleStyle').value = SIDE.titleStyle || 'both';
    if (!$('#sTopMax').options.length) $('#sTopMax').innerHTML = Array.from({ length: 10 }, (_, i) => `<option>${i + 1}</option>`).join('');
    $('#sTopMax').value = topMax();
    $('#sTopSync').innerHTML = `<label class="tick"><input type="checkbox" id="topSync" ${TOPSYNC.sync ? 'checked' : ''}><span><b>Sync Pinned to top with my phone</b><span class="soft small">${TOPSYNC.sync ? 'Your phone shows the same chats pinned to the top. Pin or unpin on either one.' : 'Your phone keeps its own pinned-to-top chats. Switch this on and it shows the ones from this Mac.'}</span></span></label>`;
    $('#sBoxes').innerHTML = Object.entries(BOXES).map(([k, n]) => `<label class="tick"><input type="checkbox" data-box="${k}" ${SIDE.off.includes(k) ? '' : 'checked'}><span><b>${n}</b></span></label>`).join('');
    $('#sPinSync').innerHTML = `<label class="tick"><input type="checkbox" id="pinSync" ${PHONEPINS.sync ? 'checked' : ''}><span><b>Sync pinned chats with my phone</b><span class="soft small">${PHONEPINS.sync ? 'Your phone and this Mac show the same pinned chats. Pin or unpin on either one.' : 'Your phone keeps its own pinned chats. Switch this on and it shows the ones from this Mac.'}</span></span></label>`;
    $('#sPins').innerHTML = PINS.filter(id => C[id]).map(id => `<div class="srow"><div class="grow"><b class="clip">${esc(C[id].t)}</b><span class="soft small clip">${esc(SIDE.names[C[id].f] || tail(C[id].f))}</span></div><button type="button" class="plain" data-unpin="${esc(id)}">Unpin</button></div>`).join('') || '<p class="soft small">Nothing pinned yet. Press the three dots beside a chat, then Pin chat.</p>';
    $('#sSetups').innerHTML = SETUPS.map(s => `<div class="srow"><div class="grow"><b>${esc(s.name)}</b><span class="soft small clip">${esc(s.server ? s.note : s.command.replace(' "$@"', ''))}${storeOf(s) ? ' · keeps its own history' : ''}</span></div><button type="button" class="plain" data-hide="${esc(s.id)}">${s.hidden ? 'Show' : 'Hide'}</button></div>`).join('');
    $('#sUsage').innerHTML = tick('usage', 'Show usage bars', 'How full each chat is, plan limits for your Claude subscription, and spending for router setups.', p.usage)
      + tick('cost', 'Show what each chat has cost', 'Counted from now on. For your subscription it is what the same work would cost at API prices.', p.cost)
      + tick('balance', 'Show OpenRouter credit left', 'Uses the OpenRouter key your router already has, sends it only to openrouter.ai, and keeps no copy.', p.balance);
    $('#sSide').innerHTML = tick('btwSave', 'Note side questions in memory.md', 'Each /btw question and answer is added to memory.md in that chat’s folder. Nothing already in the file is changed.', p.btwSave);
    $('#sAuto').innerHTML = tick('autoUpdate', 'Update by itself', 'Asks GitHub once a night, then restarts Orrelis while you are away and nothing is running. Otherwise the new version starts the next time you open the app. Nothing about you or your chats is sent.', p.autoUpdate);
    $('#sTerm').value = p.termSize || 13;
    $('#sData').textContent = $('#status').textContent; host({ op: 'record' }); if (typeof Links !== 'undefined') Links.ask();
  }
  /* the colour of every dot */
  function paintDots() {
    const mine = store.get('dots', {});
    $('#dotColours').innerHTML = [...new Set(DOT_LIST.map(d => d[3]))].map(g => `<fieldset><legend>${g}</legend><div class="dotset">${DOT_LIST.filter(d => d[3] === g).map(([k, name, usual]) => `<label class="swatch"><input type="color" data-dot="${k}" value="${esc(mine[k] || (k === 'arun' ? look.accent : usual))}"><span>${name}</span></label>`).join('')}</div></fieldset>`).join('');
  }
  $('#dotColours').addEventListener('input', e => { const k = e.target.dataset.dot; if (k) { store.set('dots', { ...store.get('dots', {}), [k]: e.target.value }); applyDots(true); } });
  $('#dotReset').addEventListener('click', () => { store.set('dots', {}); applyDots(true); paintDots(); });
  /* what the Mac side says about new versions */
  function updates(u) {
    const when = u.checked ? new Date(u.checked).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const state = u.busy ? 'Checking…' : u.failed ? `Version ${u.failed} could not replace this one. Allow Orrelis under System Settings, Privacy & Security, App Management, or download it yourself.`
      : u.ready ? `Version ${u.ready} is ready. It starts when Orrelis restarts.` : u.note || (when ? `Up to date. Last checked ${when}.` : 'Not checked yet.');
    $('#aboutVer').textContent = u.version;
    $('#sUpdate').innerHTML = `<div class="srow"><div class="grow"><b>Version ${esc(u.version)}</b><span class="soft small" role="status">${esc(state)}</span></div>${u.failed ? '<button type="button" class="plain" data-do="updatePage">Download page</button>' : ''}${u.ready ? '<button type="button" class="primary" data-do="relaunch">Restart now</button>' : `<button type="button" class="plain" data-do="updateCheck" ${u.busy ? 'disabled' : ''}>Check now</button>`}</div>`;
    const b = $('#newVer'); b.hidden = !u.ready; b.textContent = u.ready ? `Version ${u.ready} is ready` : ''; b.onclick = () => open('updates');
  }
  /* every answer to an approval, from the Mac, the phone or a notification */
  function record(list) {
    $('#sRecord').innerHTML = list.map(r => `<div class="srow"><div class="grow"><b>${esc(r.what)}${r.title ? ' · ' + esc(r.title) : ''}</b><span class="soft small clip" title="${esc(r.text || '')}">${esc(r.text || '')}</span><span class="soft small">${esc(new Date(r.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}, ${esc(r.from)}</span></div></div>`).join('') || '<p class="soft small">Nothing has been answered yet.</p>';
  }
  function open(panel = 'appearance', which = 'look', signIn = false) { paint(); show(panel); sub(which); if (!dlg.open) dlg.showModal(); if (signIn) host({ op: 'signin' }); }

  /* ----- your Claude account: Claude Code does the signing in, in your browser; this only starts it and shows how it went ----- */
  let who = null, waiting = false;
  function paintAccount() {
    const until = who?.loginExpiresAt ? new Date(who.loginExpiresAt) : null, plan = who?.subscriptionType ? ` · ${who.subscriptionType[0].toUpperCase()}${who.subscriptionType.slice(1)} plan` : '';
    const state = waiting ? 'Finish signing in in your browser. This updates by itself.' : !who ? 'Checking…' : !who.found ? 'Claude Code was not found on this Mac.'
      : !who.loggedIn ? 'Signed out' : `Signed in${plan}${until && !isNaN(until) ? ` · until ${until.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`;
    const out = who && who.found && !who.loggedIn;
    $('#sAccount').innerHTML = `<div class="srow"><div class="grow"><b>Claude account</b><span class="soft small" role="status">${esc(state)}</span></div>${waiting ? '<button type="button" class="plain" data-do="signinStop">Cancel</button>' : who?.found === false ? '' : `<button type="button" class="${out ? 'primary' : 'plain'}" data-do="signin">${out ? 'Sign in' : 'Sign in again'}</button>`}</div>`;
  }
  function account(facts) { who = facts; paintAccount(); }
  function signingIn() { waiting = true; paintAccount(); }
  /* true: signed in, false: it did not finish, null: you cancelled */
  function signedIn(ok) { waiting = false; paintAccount(); if (ok) { App.signedIn(); toast('Signed in to Claude.'); } else if (ok === false) toast('The sign-in did not finish. Try again.'); }

  const setDefault = patch => { const all = store.get('defaults', {}); all[editing] = { ...all[editing], ...patch }; store.set('defaults', all); };
  const setPref = (key, value) => { store.set('prefs', { ...prefs(), [key]: value }); App.usageAgain(); };
  dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-go],[data-sub-go],[data-hide],[data-do],[data-unpin]'); if (!b) return;
    const d = b.dataset;
    if (d.go) show(d.go);
    else if (['signin', 'signinStop', 'updateCheck', 'updatePage'].includes(d.do)) host({ op: d.do });
    else if (d.do === 'relaunch') { dlg.close(); App.restart(); }
    else if (d.unpin) { if (isPinned(d.unpin)) pinToggle(d.unpin); paint(); }
    else if (d.subGo) sub(d.subGo);
    else if (d.hide) host({ op: 'hideSetup', id: d.hide, hidden: !setupOf(d.hide).hidden });
    else if (d.do === 'usual') { store.set('profile', editing); paintModel(); drawNav(); }
    else if (d.do === 'add') { dlg.close(); addSetup(); }
    else if (d.do === 'order') { SIDE.order = ['spaces', 'projects', 'setups', 'top', 'recent', 'pinned']; SIDE.pinOrder = []; saveSide(); toast('Sidebar order reset.'); }
    else if (d.do === 'reveal') host({ op: 'reveal' });
    else if (d.do === 'edit') host({ op: 'editProfiles' });
  });
  dlg.addEventListener('change', e => {
    const el = e.target, d = el.dataset;
    if (el.id === 'mSetup') { editing = el.value; paintModel(); }
    else if (el.id === 'mModel') setDefault({ model: el.value });
    else if (el.id === 'mEffort') setDefault({ effort: el.value });
    else if (el.id === 'mUltra') setDefault({ ultracode: el.checked });
    else if (el.id === 'mMode') store.set('mode', el.value);
    else if (el.id === 'mSend') setPref('send', el.value);
    else if (el.id === 'mOnFail') setPref('onFail', el.value);
    else if (el.id === 'mRepSetup') { store.set('replacement', { profile: el.value, model: '' }); paintModel(); }
    else if (el.id === 'mRepModel') { const r = store.get('replacement', {}); store.set('replacement', { profile: r.profile || '', model: el.value }); }
    else if (el.id === 'mNote') { setPref('styleNote', el.value); $('#mNoteRow').hidden = el.value !== 'once'; App.renew(); }
    else if (el.id === 'mNoteText') { setPref('styleText', el.value.trim()); App.renew(); }
    else if (el.id === 'sBrowser') { setPref('browser', el.value); Links.ask(); }
    else if (el.id === 'sLinks') setPref('links', el.value);
    else if (el.id === 'pinSync') { syncPins(el.checked); paint(); $('#pinSync').focus(); }
    else if (el.id === 'topSync') { syncTopPins(el.checked); paint(); $('#topSync').focus(); }
    else if (el.id === 'sTopMax') { SIDE.topMax = +el.value; saveSide(); }
    else if (el.id === 'sTerm') setPref('termSize', +el.value);
    else if (el.id === 'sRecent') { SIDE.recent = +el.value; saveSide(); }
    else if (el.id === 'sWords') { SIDE.words = +el.value; saveSide(); }
    else if (el.id === 'sTitleStyle') { SIDE.titleStyle = el.value; saveSide(); }
    else if (d.box) { SIDE.off = el.checked ? SIDE.off.filter(k => k !== d.box) : [...SIDE.off, d.box]; saveSide(); }
    else if (d.pref) { setPref(d.pref, el.checked); if (d.pref === 'openChats') drawNav(); }
  });
  ChatView.sizing($('#mCompact'), n => { setDefault({ compact: n }); $('#mCompact').innerHTML = ChatView.sizeBox(n); });
  $('#sRecent').innerHTML = options([3, 5, 8, 10, 15].map(n => [n, `${n} chats`]), 5);
  $('#sWords').innerHTML = options([1, 2, 3, 4, 5, 6].map(n => [n, `Last ${n} word${n === 1 ? '' : 's'}`]), 3);
  /* ----- adding a setup to the list at the top of a chat ----- */
  function paintSetups() {
    const have = name => PROFILES.some(p => routerName(p) === name);
    const rows = ROUTER.setups.filter(s => !have(s.name)).map(s => `<div class="srow"><div class="grow"><b>${esc(s.name)}</b><span class="soft small">${s.enabled ? esc(nice(s.models.default.split('/').pop())) : 'Switched off in your router. Turn it on there first.'}</span></div>${s.enabled ? `<button type="button" class="primary" data-add="${esc(s.name)}">Add</button>` : ''}</div>`).join('');
    const cmds = (ROUTER.commands || []).filter(c => !PROFILES.some(p => p.command === `${c.name} "$@"`)).map(c => `<div class="srow"><div class="grow"><b>${esc(c.label)}</b><span class="soft small">Found on this Mac. Its server has to be running.</span></div><button type="button" class="primary" data-addcmd="${esc(c.name)}">Add</button></div>`).join('');
    const apps = ROUTER.local.filter(a => !PROFILES.some(p => p.server === a.id)).map(a => `<div class="srow"><div class="grow"><b>${esc(a.name)}</b><span class="soft small">${a.models.length ? `Runs models on this Mac. ${plural(a.models.length, 'model')} ready.` : a.running ? 'No models found in it yet.' : a.id === 'lmstudio' ? 'Installed. Switch on its server before you use it: Developer, then Start server.' : 'Installed. Open it before you use it.'}</span></div><button type="button" class="primary" data-guide="${esc(a.id)}">Add</button></div>`).join('');
    $('#addFound').innerHTML = apps + rows + cmds || '<p class="soft small">Nothing new. Ollama, LM Studio and setups in your router appear here by themselves.</p>';
  }
  /* the local models guide takes the place of the list; with an app picked, its Add button is here */
  function guide(on, id = '') {
    const app = ROUTER.local.find(a => a.id === id), box = $('#guide'), add = $('#guideAdd');
    $('#setupTitle').textContent = on ? (app ? `Add ${app.name}` : LocalGuide.TITLE) : 'Add a setup';
    $('#dlgSetup').querySelectorAll('fieldset').forEach(f => { f.hidden = on; });
    $('#dlgSetup').querySelectorAll('[data-do=back],[data-do=saveGuide]').forEach(b => { b.hidden = !on; });
    box.hidden = !on; add.hidden = !app; if (app) { add.dataset.addlocal = id; add.textContent = `Add ${app.name}`; }
    if (on) { box.innerHTML = LocalGuide.html(); box.scrollTop = 0; box.focus(); }
  }
  function addSetup() { guide(false); paintSetups(); host({ op: 'local' }); $('#addName').value = ''; $('#dlgSetup').showModal(); }
  $('#dlgSetup').addEventListener('click', e => {
    const a = e.target.closest('#guide a'); if (a) { e.preventDefault(); e.stopPropagation(); return host({ op: 'outside', url: a.href }); } /* the side window would open behind this one */
    const b = e.target.closest('[data-add],[data-addcmd],[data-addlocal],[data-guide],[data-do]'); if (!b) return;
    if (b.dataset.guide) return guide(true, b.dataset.guide);
    if (b.dataset.do === 'guide') return guide(true);
    if (b.dataset.do === 'back') return guide(false);
    if (b.dataset.do === 'saveGuide') return host({ op: 'saveText', name: LocalGuide.TITLE + '.txt', text: LocalGuide.text() });
    if (b.dataset.addlocal) { host({ op: 'addSetup', name: b.dataset.addlocal, kind: 'local' }); $('#dlgSetup').close(); }
    else if (b.dataset.add) { host({ op: 'addSetup', name: b.dataset.add, kind: 'router' }); $('#dlgSetup').close(); }
    else if (b.dataset.addcmd) { host({ op: 'addSetup', name: b.dataset.addcmd, kind: 'command' }); $('#dlgSetup').close(); }
    else if (b.dataset.do === 'command') {
      const name = $('#addName').value.trim();
      if (!/^[A-Za-z0-9._-]+$/.test(name)) return toast('One word only, exactly as you would type it in Terminal.');
      host({ op: 'addSetup', name, kind: 'command' }); $('#dlgSetup').close();
    } else if (b.dataset.do === 'helper') { $('#dlgSetup').close(); App.helper(); }
  });

  $('#addName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#dlgSetup [data-do=command]').click(); } });

  host({ op: 'updates' });
  return { updates, record, account, signingIn, signedIn, open, paint: () => { if (dlg.open) paint(); }, addSetup, found: () => { if ($('#dlgSetup').open) paintSetups(); if (dlg.open) paintModel(); } };
})();
