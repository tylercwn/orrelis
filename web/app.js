/* ---------- What makes it an app: chats inside the window, saved commands, live updates ---------- */
const App = (() => {
  const MISSING = 'This folder has moved or been deleted, so Claude Code can’t reopen the chat. You can still see its commands.';
  const THEME = { background: '#0b0b11', foreground: '#e9e7f5', cursor: '#a584ff', selectionBackground: '#4a3f7a', black: '#1d1c28', brightBlack: '#6f6b85',
    red: '#ff7a8c', brightRed: '#ff9aa8', green: '#5fd39a', brightGreen: '#84e6b4', yellow: '#eab063', brightYellow: '#ffcf8a', blue: '#5f9bff', brightBlue: '#8cb8ff',
    magenta: '#c08bff', brightMagenta: '#d6b0ff', cyan: '#45d0bd', brightCyan: '#7ae5d6', white: '#cfccdd', brightWhite: '#ffffff' };
  const HELPER = 'Please help me add a new model provider or setup to Claude Code Router, so it shows up in Orrelis.\n\nRules: never ask me to paste an API key into this chat; tell me which file to put it in and I will add it myself. Back up the router settings first, and ask me before changing anything.\n\nStart by asking me which provider I want.';
  const tabs = new Map();
  let active = null, made = 0, kind = 'app', only = null, rows = [], asking = null, findT = 0, side = null;
  /* what is known about limits and spending; each is asked for no more often than it needs to be */
  let CLAUDE = store.get('claudeFacts', null);
  const SPEND = {}, BAL = {}, asked = {};

  const uuid = () => ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
  const profileName = id => setupOf(id)?.name || id;
  const chatFor = sid => sid && C['c' + sid];
  const defaults = profile => { const d = store.get('defaults', {})[profile] || {}; return { model: d.model || '', effort: d.effort || '', ultracode: !!d.ultracode, compact: d.compact || 0 }; };
  /* new and reopened chats start in Auto (changeable in Settings). One provider tested never replied in Auto, so it is left out. */
  const startMode = (profile, model) => { const mode = store.get('mode', 'auto'); if (mode === 'auto' && kindOf(setupOf(profile)) === 'local') return ''; /* a small model should not be the one deciding what is safe */ return mode === 'auto' && providerOf({ profile, model: model ?? defaults(profile).model }).startsWith('unjailed') ? '' : mode; };

  const remoteTab = sid => [...tabs.values()].find(x => x.kind === 'chat' && x.sid === sid);
  function askingList() { return [...tabs.values()].filter(t => t.kind === 'chat').flatMap(ChatView.waiting); }

  /* ----- tabs ----- */
  function badge() { const n = tabs.size, b = $('[data-view=term]'); b.textContent = n ? `Chats ${n}` : 'Chats'; const w = new Set(askingList().map(a => a.tab)).size; $('[data-view=appr]').textContent = w ? `Approvals ${w}` : 'Approvals'; }
  /* ----- the page after the last chat: search at the bottom, results above it, then your whole tree ----- */
  let finder = null;
  function findPane() {
    if (finder) return finder;
    finder = document.createElement('div'); finder.className = 'chatpane finder';
    finder.innerHTML = '<div class="flist"></div><div class="cfoot"><div class="composer"><input type="search" placeholder="Search your chats" aria-label="Search your chats"></div></div>';
    $('#terms').append(finder);
    const box = finder.querySelector('input');
    box.addEventListener('input', () => { paintFind(); finder.querySelector('.flist').scrollTop = 0; });
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finder.querySelector('[data-found]')?.click(); if (e.key === 'Escape') { box.value = ''; paintFind(); } });
    finder.addEventListener('click', e => { const b = e.target.closest('[data-found],[data-sel]'), id = b?.dataset.found || b?.dataset.sel; if (!C[id]) return; e.stopPropagation(); open(id); });
    return finder;
  }
  function paintFind() {
    const f = findPane(), words = f.querySelector('input').value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = !words.length ? [] : projects.flatMap(p => p.chats).filter(c => { const s = `${c.t} ${P[c.pid].name} ${c.f}`.toLowerCase(); return words.every(w => s.includes(w)); }).sort((a, b) => a.d - b.d).slice(0, 40);
    const results = !words.length ? '' : `<h3>${hits.length ? plural(hits.length, 'result') : 'No chats match'}</h3>` + hits.map(c => `<button type="button" class="found" data-found="${c.id}">${lamp(c)}<span class="clip"><b>${esc(c.t)}</b><span class="soft small">${esc(P[c.pid].name)}</span></span><i class="soft small">${ago(c.d)}</i></button>`).join('');
    f.querySelector('.flist').innerHTML = `${results}<h3>All your chats</h3><div role="tree" aria-label="All your chats">${treeHtml()}</div>`;
  }
  /* two fingers sideways: the next or previous chat at the top; one more past the last is the search page */
  let pushed = 0, spent = false, rest = 0;
  function sideways(el, dx) {
    for (; el && el.id !== 'term'; el = el.parentElement) {
      if (el.scrollWidth <= el.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
      if (dx > 0 ? el.scrollLeft < el.scrollWidth - el.clientWidth - 1 : el.scrollLeft > 0) return true;
    }
    return false;
  }
  function step(dir) {
    const ids = [...tabs.keys()], next = ids[ids.indexOf(active) + dir];
    if (!next) return;
    show(next);
    const pane = tabs.get(next).el, way = dir > 0 ? 'from-right' : 'from-left';
    pane.classList.add(way); setTimeout(() => pane.classList.remove(way), 260);
  }
  $('#term').addEventListener('wheel', e => {
    if (S.view !== 'term') return;
    clearTimeout(rest); rest = setTimeout(() => { pushed = 0; spent = false; }, 160); // the gesture ends when the fingers (and glide) stop
    if (e.ctrlKey || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5) return;
    if (sideways(e.target, e.deltaX)) { spent = true; return; } // a wide table or code block scrolls first
    e.preventDefault();
    if (spent) return;
    pushed += e.deltaX;
    if (Math.abs(pushed) > 80) { spent = true; step(Math.sign(pushed)); }
  }, { passive: false });

  /* the chat in front of you counts as read, here, in your other windows and on the phone */
  const looked = new Map();
  let hold = false; /* opening a chat without leaving the tab you are on */
  const fronted = () => S.view === 'term' || !!active && S.view === 'appr' && Approvals.tab() === active; /* the active chat can be seen */
  function look() {
    const t = tabs.get(active); if (!t?.sid || !document.hasFocus() || !fronted()) return;
    looked.set(t.sid, Date.now()); const c = chatFor(t.sid); if (c) c.new = 0;
    host({ op: 'seen', sid: t.sid });
  }
  addEventListener('blur', look);
  addEventListener('focus', () => { look(); drawNav(); });

  /* a chat running in this window knows best; for the rest, what Claude Code says about it */
  const working = sid => { const t = [...tabs.values()].find(x => x.sid === sid && x.proc); return t ? !!t.busy : chatFor(sid)?.live === 'busy'; };
  const redraw = () => { if (['graph', 'tree', 'grid'].includes(S.view) && quiet()) render(); };

  let publishT = 0;
  function marks() { look(); clearTimeout(publishT); publishT = setTimeout(publishRemote, 80); badge(); drawNav(); saveSession(); if (typeof Approvals !== 'undefined' && !hold) Approvals.paint(); host({ op: 'pending', list: askingList(), history: store.get('approvals', []) }); }
  function draw() {
    if (!tabs.has(active)) active = null;
    const t = tabs.get(active), term = t?.kind === 'term';
    marks();
    $('#termbar').innerHTML = term ? `<code title="${esc(t.command)}">${esc(t.command || 'Starting…')}</code><button class="plain" data-tool="copy">Copy command</button>${t.sid ? '<button class="plain" data-tool="switch">Chat view</button><button class="plain" data-tool="ran">Commands</button><button class="plain" data-tool="pin">Add to desktop</button><button class="plain" data-tool="iterm">Open in iTerm</button>' : ''}` : '';
    $('#termbar').hidden = !term;
    $('#terms').classList.toggle('none', !t);
    for (const x of tabs.values()) x.el.hidden = x.id !== active;
    if (t) requestAnimationFrame(() => { if (S.view !== 'term' || !tabs.has(t.id)) return; if (term) t.fit.fit(); }); /* never grab the cursor: only opening or clicking a chat focuses its box */
  }
  const focusBox = t => { if (!t || t.kind !== 'chat' || t.box.readOnly || document.querySelector('dialog[open]')) return; t.box.focus(); };
  function show(id) { look(); active = id; if (S.view === 'term' || hold) draw(); else setView('term'); requestAnimationFrame(() => focusBox(tabs.get(id))); }
  function tab(info, kind) {
    const id = 't' + (++made) + '-' + Date.now().toString(36);
    if (S.view !== 'term' && !hold) setView('term');
    const el = document.createElement('div'); $('#terms').classList.remove('none'); $('#terms').append(el);
    for (const x of tabs.values()) x.el.hidden = true;
    const t = { ...info, id, el, kind, done: false }; tabs.set(id, t); active = id;
    return t;
  }
  function start(info, request) {
    const t = tab(info, 'term'), id = t.id; t.el.className = 'termbox';
    const term = new Terminal({ fontFamily: '"SF Mono",Menlo,monospace', fontSize: prefs().termSize || 13, cursorBlink: true, scrollback: 20000, theme: THEME, macOptionIsMeta: true });
    const fit = new FitAddon.FitAddon(); term.loadAddon(fit); term.open(t.el); fit.fit();
    term.onData(data => host({ op: 'input', tab: id, data }));
    term.onResize(({ cols, rows }) => host({ op: 'resize', tab: id, cols, rows }));
    term.attachCustomKeyEventHandler(e => { if (e.key !== 'Enter' || !e.shiftKey) return true; if (e.type === 'keydown') host({ op: 'input', tab: id, data: '\x1b\r' }); e.preventDefault(); return false; });
    t.el.addEventListener('keydown', e => e.stopPropagation()); /* keys typed into a terminal stay there */
    Object.assign(t, { term, fit, command: '' }); draw();
    host({ op: 'open', tab: id, cols: term.cols, rows: term.rows, ...request });
    return id;
  }
  /* the chat screen: history is read straight from disk; Claude is only started when you send something */
  function talk(info) {
    /* a saved chat that is running somewhere else opens here as a mirror: it catches up by itself, and what you type goes to the window running it */
    const c = info.sid && !info.fresh ? chatFor(info.sid) : null;
    const mirror = !!c && elsewhere(info.sid);
    const t = tab({ pending: [], proc: false, busy: false, saved: !info.fresh, limit: 300, total: 0, ...defaults(info.profile), ...info, mirror, mode: info.mode || startMode(info.profile, info.model) }, 'chat');
    ChatView.mount(t); draw(); usage(t);
    const kept = store.get('drafts', {})[t.sid];
    if (info.draft || kept) { t.box.value = info.draft || kept; t.box.dispatchEvent(new Event('input')); }
    if (mirror) ChatView.where(t, away[t.sid] ? 'window' : 'app');
    if (t.fresh) ChatView.note(t, info.draft ? 'Check the message below, then press Send.' : 'New chat. Type your first message below.');
    else { ChatView.note(t, 'Loading the chat…'); host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit }); }
    requestAnimationFrame(() => focusBox(t));
    return t.id;
  }
  /* a chat reopens on the model it had. After a model from elsewhere, the next setup has to be told to use its own */
  function modelFor(t) {
    if (t.model || !t.sid) return t.model || '';
    const setup = setupOf(t.profile), kind = kindOf(setup), had = t.seen || C['c' + t.sid]?.m;
    if (!had || kind === 'local' || !(family(had) === 'local' || kind === 'claude' && family(had) !== 'claude')) return '';
    return routerSetup(setup)?.models.default || 'default';
  }
  function ensure(t) {
    if (t.renew && !t.busy && !Agents.summary(t).some(a => a.state === 'running')) halt(t); /* a new compact size is only read when Claude starts */
    if (t.proc) return;
    t.renew = false;
    t.proc = true; t.total = 0;
    host({ op: 'chat', tab: t.id, folder: t.cwd, profile: t.profile, mode: t.mode, name: t.name || '', title: t.title, model: modelFor(t), effort: t.effort, compact: t.compact, ultracode: t.ultracode && setupOf(t.profile)?.family === 'claude', [t.saved ? 'resume' : 'new']: t.sid });
  }
  /* chats this app has run itself: an "open elsewhere" mark on one of these is our own */
  const ran = new Set();
  function halt(t) { if (!t.proc) return; host({ op: 'close', tab: t.id }); t.proc = false; taken(t); t.asks.clear(); ChatView.busy(t, false); Agents.settled(t); marks(); }
  function submit(t, text, accepted, pictures = [], visible = false) {
    if (text.startsWith('!')) { const command = text.slice(1).trim(); if (!command) return; accepted(); const n = 's' + (++made); const el = ChatView.put(t, 'shellcmd', 'You ran', `<code class="run">! ${esc(command)}</code>`); el.dataset.shell = n; t.ranHere = [...(t.ranHere || []), { n, command, output: null }].slice(-4); marks(); t.newest.jump(); return host({ op: 'shell', tab: t.id, n, folder: t.cwd, command, sid: t.sid, title: t.title }); }
    if (inWindow(t)) return pass(t, text, accepted, pictures);
    if (!t.proc && !t.sure && elsewhere(t.sid)) {
      if ([...tabs.values()].some(x => x !== t && x.sid === t.sid)) return ask('This chat is open somewhere else', 'Two places writing to one chat can tangle its history. Closing the other one keeps anything you had typed there.',
        [['Close other chat', () => closeOther(t, text, accepted, pictures, visible)], ['Show other chat', () => showOther(t)], ['Send anyway', () => sendAnyway(t, text, accepted, pictures, visible)]]);
      return ask('This chat is running in iTerm or another app', 'Two places writing to one chat can tangle its history. Stop it there and send again, or carry on here in a copy. The original stays as it is.',
        [['Carry on in a copy', async () => { if (await copyOf(t, `${t.title} (copy)`, { draft: text })) accepted(); }], ['Send anyway', () => sendAnyway(t, text, accepted, pictures, visible)]]);
    }
    if (!t.saved && !t.name) t.name = (text.replace(/(^|\n\n)\[Attached files\]\n[\s\S]*$/, '') || tail(text)).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!t.saved && t.title === 'New chat') { t.title = t.name; t.el.querySelector('.ctitle').textContent = t.title; }
    ensure(t); accepted(); ran.add(t.sid);
    t.lastAt = Date.now(); t.quietTold = false;
    const queued = t.busy ? uuid() : ''; /* Claude is busy: it takes this when it is free, or at once with Send now */
    Agents.cleared(t);
    t.moving = true; ChatView.you(t, text); t.moving = false; ChatView.busy(t, true); if (queued) { t.waits = [...(t.waits || []), { id: queued, text }]; ChatView.waits(t); } t.newest.jump();
    t.since = new Date().toISOString();
    /* a model that can see is shown the pictures; one that can't is asked not to open them, since many providers refuse the whole chat after that */
    const unseen = pictures.length && !visible ? ['<picture-note>The model in use may not be able to view pictures. Do not open the attached pictures with the Read tool; you only have their names and locations. Say so if the request depends on seeing them.</picture-note>'] : [];
    host({ op: 'say', tab: t.id, uuid: queued, texts: [...t.pending, text, ...unseen], pictures: visible ? pictures : [], sid: t.sid, title: t.title }); t.pending = []; t.ranHere = (t.ranHere || []).filter(r => r.output === null);
    marks();
  }
  /* Claude Code keeps waiting messages when it is interrupted, and starts on the next one at once */
  function sendNow(t) { if (inWindow(t)) return relay(t, { now: true }); if (t.busy && t.waits?.length) host({ op: 'interrupt', tab: t.id }); }
  function taken(t, id) { if (!t.waits?.length) return; t.waits = id ? t.waits.filter(w => w.id !== id) : []; ChatView.waits(t); marks(); }
  const interrupt = t => inWindow(t) ? relay(t, { stop: true }) : host({ op: 'interrupt', tab: t.id });

  /* ----- a chat that another window of Orrelis is running ----- */
  let away = {}; /* chat id: how that window has it set up */
  const inWindow = t => !t.proc && !!away[t.sid];
  const elsewhere = sid => !!away[sid] || !!chatFor(sid)?.live && !ran.has(sid);
  const relays = new Map();
  /* hands something to the window running the chat, the same way the phone does */
  function relay(t, what, done = () => {}) { const n = 'r' + (++made); relays.set(n, (ok, why) => { done(ok); if (!ok) toast(why || 'The other window did not answer.'); }); host({ op: 'relay', n, sid: t.sid, ...what }); }
  function pass(t, text, accepted, pictures) {
    accepted();
    const mine = { text, before: ChatView.same(t, text), at: Date.now() }, notes = t.pending; t.pending = [];
    t.sent = [...(t.sent || []), mine]; ChatView.you(t, text); t.newest.jump(); t.next = 0;
    relay(t, { text, pics: pictures, before: notes }, ok => {
      if (ok) return; /* nothing is lost: it goes back in the box */
      t.sent = t.sent.filter(s => s !== mine); t.pending = [...notes, ...t.pending]; t.box.value = [text, t.box.value].filter(Boolean).join('\n'); t.box.dispatchEvent(new Event('input'));
      host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit });
    });
  }
  /* setup, model, effort and permissions are changed where the chat runs */
  const there = (change, patch) => (t, v) => {
    if (!inWindow(t)) return change(t, v);
    const p = patch(v); relay(t, { tune: true, ...Object.fromEntries(Object.entries(p).map(([k, x]) => [k, String(x)])) }, ok => { if (ok) Object.assign(t, p); ChatView.paint(t); });
  };
  /* copies follow the chat they show, and become ordinary chats again when it is no longer running anywhere else */
  function follow() {
    for (const t of tabs.values()) {
      if (t.kind !== 'chat' || !t.saved && !away[t.sid]) continue;
      const out = !t.proc && elsewhere(t.sid), was = !!t.mirror, set = away[t.sid];
      if (out !== was) { t.mirror = out; if (out) t.stamp = -1; else { t.sent = []; ChatView.peeked(t, {}); host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit }); } }
      if (out && set) for (const k of ['profile', 'model', 'effort', 'mode', 'ultracode', 'compact']) if (set[k] !== undefined) t[k] = set[k];
      if (out || was) { t.waits = out && set?.waits || []; ChatView.waits(t); }
      if (out !== was || out && set) { ChatView.where(t, !out ? '' : set ? 'window' : 'app'); ChatView.paint(t); }
    }
  }
  function windows(now) {
    for (const sid of Object.keys(away)) if (!now[sid]) ran.add(sid); /* that window let go of it: Claude Code's "still open" mark is a leftover */
    away = now; follow();
  }

  /* a mirror shows the reply being written in the other window, and reloads the saved chat whenever that changes */
  function mirrorTick() {
    const t = tabs.get(active);
    if (!document.hidden && t?.mirror && t.newest.on()) host({ op: 'peek', tab: t.id, sid: t.sid });
  }
  function peeked(id, d) {
    const t = tabs.get(id); if (!t?.mirror || !t.newest.on()) return;
    if (d.stamp !== t.stamp && Date.now() > (t.next || 0)) { t.stamp = d.stamp; t.next = Date.now() + 1200; host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit }); }
    ChatView.peeked(t, d);
  }
  setInterval(mirrorTick, 500);
  addEventListener('focus', () => { for (const t of tabs.values()) if (t.mirror) t.next = 0; mirrorTick(); });

  /* what the phone page needs to draw its setup, model and effort buttons; sent only when it changes */
  let remoteSent = '';
  function publishRemote() {
    try {
      const setups = PROFILES.map(p => {
        const slots = ChatView.choices({ profile: p.id })[0]?.[1] || [];
        return { id: p.id, name: p.name, family: p.family, router: !!routerSetup(p), kind: kindOf(p), slots: slots.map(([value, name, detail]) => [value, detail && (name.endsWith('slot') || p.server) ? `${name}: ${detail}` : name]) };
      });
      const providers = ROUTER.providers.map(p => ({ name: p.name, models: p.models.map(m => [`${p.name}/${m}`, nice(m.split('/').pop()), ChatView.priceText(`${p.name}/${m}`)]) }));
      const chats = {};
      for (const t of tabs.values()) {
        if (t.kind !== 'chat' || t.side || !t.sid) continue;
        const c = ChatView.chipOf(t);
        chats[t.sid] = { profile: t.profile, model: t.model || '', effort: t.effort || '', setup: c.label, modelName: c.model, short: c.short, busy: !!t.busy, working: working(t.sid), mirror: !!t.mirror, proc: !!t.proc, mode: t.mode || '', ultracode: !!t.ultracode, compact: t.compact || 0, was: t.was || [], sees: ChatView.canSee(t), agents: Agents.summary(t), waits: t.waits || [], ran: t.ranHere || [] };
      }
      const data = { setups, providers, efforts: ChatView.EFFORTS, modes: ChatView.MODES, commands: ChatView.commands(), chats, dots: store.get('dots', {}), pinned: phonePinned().map(id => id.slice(1)), pinSync: PHONEPINS.sync, pinOrder: SIDE.pinOrder, names: SIDE.names, top: TOPS.map(id => id.slice(1)), topSync: TOPSYNC.sync };
      const text = JSON.stringify(data);
      if (text === remoteSent) return;
      remoteSent = text;
      host({ op: 'remote', data });
    } catch (e) { /* the phone page just shows what it had */ }
  }
  setInterval(publishRemote, 3000);

  /* a chat that has gone quiet while working may be waiting for a permission request on the Mac */
  let stalledSent = '';
  setInterval(() => {
    const list = [];
    for (const t of tabs.values()) {
      if (t.kind !== 'chat' || !t.proc || !t.busy) continue;
      const quiet = Math.round((Date.now() - (t.lastAt || Date.now())) / 1000);
      if (quiet < 90) continue;
      list.push({ sid: t.sid, title: t.title, quiet });
      if (!t.quietTold) {
        t.quietTold = true;
        ChatView.note(t, 'No reply for a while. If your Mac is asking whether this chat may use your files or folders, it waits until you answer that request on the Mac.');
      }
    }
    const key = JSON.stringify(list);
    if (key === stalledSent) return;
    stalledSent = key;
    host({ op: 'stalled', list });
  }, 10000);
  function setSetup(t, profile) {
    halt(t); Object.assign(t, { profile, models: null, ...defaults(profile) }); if (['', 'auto'].includes(t.mode)) t.mode = startMode(profile);
    const moved = t.saved && storeOf(setupOf(profile)) !== (t.only || '');
    ChatView.note(t, `Your next message uses ${profileName(profile)}.${moved ? ' It keeps its own history, so this chat carries on there as a copy. The original stays as it is.' : ''}`);
    ChatView.paint(t); usage(t); publishRemote();
  }
  /* ----- when a provider stops working ----- */
  const REPLACEMENT = () => store.get('replacement', {});
  const usedBy = p => { const s = storeOf(p); return ALL.filter(c => (c.only || '') === s).length; };
  /* the setup you chose, or with none chosen the one most of your chats use */
  function replacement(t) {
    const r = REPLACEMENT(), picked = PROFILES.find(p => p.id === r.profile && p.id !== t?.profile && !p.hidden);
    const setup = picked || PROFILES.filter(p => !p.hidden && p.id !== t?.profile).sort((a, b) => usedBy(b) - usedBy(a))[0];
    if (!setup) return null;
    const model = setup === picked ? r.model || '' : '';
    return { profile: setup.id, model, name: setup.name + (model ? ` · ${nice(model.split('/').pop())}` : '') };
  }
  const providerProblem = why => /connect|refused|fetch failed|not answering|stopped answering|no models|asks for a key|not found|does not have|not logged in|authentication|OAuth|401|403|404|408|429|5\d\d|overloaded|rate limit|api error|invalid|model/i.test(String(why));
  function providerDown(t, why) {
    if (!t || t.kind !== 'chat' || t.side || t.mirror || !providerProblem(why)) return;
    const rep = replacement(t), from = profileName(t.profile);
    const use = () => { if (!rep) return; setSetup(t, rep.profile); if (rep.model) tune(t, { model: rep.model }); ChatView.note(t, `${from} could not answer, so this chat now uses ${rep.name}. Change it back from the button above the message box.`); };
    if (prefs().onFail === 'auto') { if (rep) use(); return; }
    ask(`${from} is not working`, `Claude could not answer with ${from}: ${String(why).replace(/\\s+/g, ' ').slice(0, 140)}. Which provider and model should this chat use now?`,
      [...(rep ? [[`Use ${rep.name}`, use]] : []), ['Choose another', () => t.el.querySelector('[data-menu=model]').click()]]);
  }
  function setMode(t, mode) { t.mode = mode; if (!t.proc) return; if (mode) host({ op: 'tune', tab: t.id, mode }); else { halt(t); ChatView.note(t, 'Your next message uses your usual permissions.'); } }
  /* model, effort and ultracode change straight away in a running chat; going back to "usual" needs a restart */
  function tune(t, patch) {
    Object.assign(t, patch);
    if (patch.compact !== undefined) { t.renew = t.proc; saveSession(); }
    else if (t.proc) { if (patch.model && kindOf(setupOf(t.profile)) === 'local') { halt(t); ChatView.note(t, `Your next message uses ${ChatView.chipOf(t).model}.`); } /* its helpers use the same model, so they change with it */
      else if (patch.model === '' || patch.effort === '') { halt(t); ChatView.note(t, 'Your next message uses your usual setting.'); } else host({ op: 'tune', tab: t.id, ...patch }); }
    usage(t); ChatView.paint(t); publishRemote();
  }
  function remove(t) { if (t.kind === 'term') { host({ op: 'close', tab: t.id }); t.term.dispose(); } else halt(t); t.el.remove(); tabs.delete(t.id); if (active === t.id) active = [...tabs.keys()].pop() || null; }
  function shut(id, sure) {
    const t = tabs.get(id); if (!t) return;
    if (!sure && (t.kind === 'chat' ? t.busy : !t.done && chatFor(t.sid)?.live === 'busy')) return ask('Claude is still working in this chat', 'Closing stops it part way. The chat is saved and you can reopen it.', [['Close it', () => shut(id, true)]]);
    remove(t); draw();
  }
  /* swap between the chat screen and Claude Code's own terminal screen, same chat */
  function swap(t) {
    if (t.mirror) return toast('This chat is running in another window. Switch to the terminal view from there.');
    if (!t.sid || (t.kind === 'chat' && !t.saved)) return toast('Send a first message, then you can switch.');
    const info = { title: t.title, sid: t.sid, cwd: t.cwd, folder: t.folder, profile: t.profile, only: t.only };
    remove(t);
    if (t.kind === 'term') talk(info); else start(info, { resume: info.sid, folder: info.cwd, profile: info.profile, model: modelFor(t), title: info.title, mode: t.mode ?? startMode(info.profile), compact: t.compact ?? defaults(info.profile).compact });
  }

  /* ----- opening chats ----- */
  function ask(title, text, choices) {
    $('#askTitle').textContent = title; $('#askText').textContent = text; asking = choices;
    $('#askDo').innerHTML = '<button class="plain" value="cancel">Cancel</button>' + choices.map(([n], i) => `<button class="${i ? 'plain' : 'primary'}" value="${i}">${esc(n)}</button>`).join('');
    $('#dlgAsk').returnValue = ''; $('#dlgAsk').showModal();
  }
  function open(chatId, o = {}) {
    const c = C[chatId]; if (!c) return;
    if (c.x) return toast(MISSING);
    const where = o.where || 'app', profile = resumeProfile(c, o.profile);
    const mine = [...tabs.values()].find(t => t.sid === c.sid);
    if (where === 'app') { if (mine) return show(mine.id); return talk({ title: c.t, sid: c.sid, cwd: c.cwd, folder: c.f, profile, only: c.only, n: c.n }); }
    toITerm({ sid: c.sid, cwd: c.cwd, title: c.t, profile }, mine, o.sure);
  }
  /* close the other place this chat is open, carrying anything typed there to the top of this box */
  /* you have decided it is fine: this chat stops asking, until it is closed */
  function sendAnyway(t, text, accepted, pictures, visible) { t.sure = true; submit(t, text, accepted, pictures, visible); }
  /* the copy in this window comes to the front; the window running it elsewhere is raised. A copy in iTerm cannot be shown from here */
  function showOther(t) {
    const twin = [...tabs.values()].find(x => x !== t && x.sid === t.sid);
    if (twin) return show(twin.id);
    host({ op: 'wake', sid: t.sid });
  }
  function closeOther(t, text, accepted, pictures, visible) {
    const other = [...tabs.values()].find(x => x !== t && x.sid === t.sid);
    if (!other) return toast('This chat is running in iTerm or another window. Stop it there, then send here.');
    const typed = (other.box?.value || '').trim();
    if (typed) t.box.value = typed + (t.box.value ? '\n' + t.box.value : '');
    shut(other.id, true); t.sure = true; submit(t, text, accepted, pictures, visible);
  }
  /* a fork is a real chat from the start: everything said so far, under its own id and name. The original is only read. */
  const forks = new Map();
  async function copyOf(t, name, more = {}, wrap = work => work()) {
    const sid = uuid(), only = storeOf(setupOf(t.profile));
    const made = await new Promise(done => { forks.set(sid, done); host({ op: 'fork', sid: t.sid, to: sid, name, profile: t.profile }); });
    if (!made) return toast('The fork could not be made. Your chat is as it was.');
    const from = chatFor(t.sid);
    if (from && !chatFor(sid)) { /* shown at once, beside the original; the next look at the disk fills in the rest */
      const c = { ...from, id: 'c' + sid, k: sid, sid, t: name, only, live: '', end: 'done', new: 0, web: '', tab: '', page: '' };
      C[c.id] = c; ALL.push(c); P[c.pid].chats.push(c); plant(c); summarise(P[c.pid]); rebuild();
      const beside = list => { const i = list.indexOf(from.id); if (i >= 0) list.splice(i + 1, 0, c.id); return i >= 0; };
      if (beside(PINS)) store.set('pinned', PINS);
      if (!PHONEPINS.sync && PHONEPINS.list && beside(PHONEPINS.list)) store.set('phonePins', PHONEPINS);
    }
    const id = wrap(() => talk({ title: name, sid, cwd: t.cwd, folder: t.folder, profile: t.profile, mode: t.mode, only, saved: true, n: t.n, ...more }));
    drawNav(); return tabs.get(id);
  }
  function fork(t) {
    if (!t.saved) return toast('Send a first message, then you can fork this chat.');
    askName(`${t.title} (fork)`, async name => { if (await copyOf(t, name)) toast('Forked. You are now in the new chat.'); }, 'Name the fork', 'Fork');
  }
  /* the same from the sidebar, whether or not the chat is open */
  function forkFrom(chatId) {
    const c = C[chatId]; if (!c) return;
    if (c.x) return toast(MISSING);
    fork(source(c));
  }
  const source = c => [...tabs.values()].find(t => t.kind === 'chat' && t.sid === c.sid) || { saved: true, title: c.t, sid: c.sid, cwd: c.cwd, folder: c.f, profile: resumeProfile(c), only: c.only, n: c.n };
  /* opens something behind whatever the Mac is showing, for the phone */
  function behind(work) {
    const was = active, focus = document.activeElement; let made;
    hold = true; try { made = work(); } finally { hold = false; }
    if (tabs.has(was)) { active = was; draw(); }
    if (focus?.isConnected && focus !== document.body) focus.focus({ preventScroll: true });
    return made;
  }
  function toITerm(t, mine, sure) {
    if (t.mirror) return toast('This chat is running in another window. Open it in iTerm from there.');
    const c = chatFor(t.sid);
    if (!sure && c?.live && !ran.has(t.sid) && !(mine?.proc || mine?.kind === 'term')) return ask('This chat is already open in another window', 'Two windows writing to one chat can tangle its history. Opening it here closes this app’s copy.',
      [['Open it anyway', () => toITerm(t, mine, true)]]);
    if (mine) { if (mine.kind === 'term') { remove(mine); draw(); } else halt(mine); } /* never two writers from this app */
    ran.delete(t.sid); // iTerm owns it now
    host({ op: 'iterm', resume: t.sid, folder: t.cwd, profile: t.profile, model: modelFor(mine || t), title: t.title, mode: mine?.mode ?? startMode(t.profile), compact: mine?.compact ?? defaults(t.profile).compact });
    toast('Opening in iTerm…');
  }
  function newChat(request, trusted) {
    const { folder, profile, mode, name, where, draft } = request;
    if (!trusted && !ALL.some(c => c.f === folder)) return ask('Do you trust this folder?', `Claude has not been used in ${folder} from here before. It may run settings and scripts found inside it.`, [['I trust it', () => newChat(request, true)]]);
    const sid = uuid();
    if (where === 'iterm') return host({ op: 'iterm', new: sid, folder, profile, mode: mode || startMode(profile), name, title: name || 'New chat', compact: defaults(profile).compact });
    return talk({ fresh: true, title: name || 'New chat', name, sid, cwd: folder, folder, profile, mode, draft, only: storeOf(setupOf(profile)) });
  }
  const helper = () => newChat({ folder: '~', profile: chosen(''), mode: 'manual', name: 'Add a model provider', where: 'app', draft: HELPER });

  /* ----- usage, credit and cost ----- */
  function want(what, key, every, extra) { if (Date.now() - (asked[what + key] || 0) < every) return; asked[what + key] = Date.now(); host({ op: 'info', kind: what, key, ...extra }); }
  const providerOf = t => String(t.model?.includes('/') ? t.model : routerSetup(setupOf(t.profile))?.models.default || '').split('/')[0];
  function usage(t) {
    if (!prefs().usage) return;
    const setup = setupOf(t.profile), router = routerName(setup);
    if (setup?.family === 'claude') return want('claude', 'claude', 300000);
    if (!router) return;
    want('spend', router, 60000, { client: 'Profile: ' + router });
    const provider = providerOf(t);
    if (prefs().balance && provider.startsWith('openrouter')) want('balance', provider, 120000, { provider });
  }
  const meter = (label, percent, text) => `<div class="ubar"><span>${label}</span><i><b style="width:${clamp(percent, 0, 100)}%"></b></i><em>${text}</em></div>`;
  const resets = stamp => stamp ? `, resets ${new Date(stamp).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
  const planBar = (label, w) => w ? `<span class="ubar" title="${label}: ${Math.round(w.utilization)}% used${resets(w.resets_at)}"><span>${label}</span><i><b style="width:${clamp(w.utilization, 0, 100)}%"></b></i><em>${Math.round(w.utilization)}%</em></span>` : '';
  /* how full a chat is. Full means the point where Claude Code compacts it. That point depends only on the setup, model and compact size, so it is remembered for chats that are not running */
  const roomKey = t => [t.profile, t.model || '', t.compact || ''].join('|');
  function filled(t, used, room) {
    if (room) { const all = store.get('rooms', {}); if (all[roomKey(t)] !== room) { all[roomKey(t)] = room; store.set('rooms', all); } }
    if (used) t.used = used;
    ChatView.paint(t);
  }
  function contextBar(t) {
    if (!t.used) return '';
    const room = store.get('rooms', {})[roomKey(t)] || t.compact, size = ChatView.sizeName(t.used);
    if (!room) return `<span class="ubar bare" title="This chat holds ${size} tokens. The bar appears after your next message."><span>Context</span><em>${size}</em></span>`;
    const pc = Math.min(100, Math.round(100 * t.used / room));
    return `<span class="ubar${pc >= 80 ? ' high' : ''}" title="Context: ${size} of ${ChatView.sizeName(room)} tokens used. At 100% Claude compacts the chat."><span>Context</span><i><b style="width:${pc}%"></b></i><em>${pc}%</em></span>`;
  }
  const usageHtml = t => prefs().usage ? contextBar(t) + planHtml(t) : '';
  function planHtml(t) {
    const setup = setupOf(t.profile), router = routerName(setup);
    if (setup?.family === 'claude') {
      const l = CLAUDE?.limits;
      return l ? planBar('5-hour', l.five_hour) + planBar('Week', l.seven_day) : `<span class="soft small">${esc(CLAUDE?.why || 'Reading your plan’s limits…')}</span>`;
    }
    if (!router) return '';
    const provider = providerOf(t), spend = SPEND[router], bal = BAL[provider], notes = [];
    let out = '';
    if (bal?.total > 0) out = meter('Credit', 100 * bal.used / bal.total, `$${Math.max(0, bal.total - bal.used).toFixed(2)} left of $${bal.total.toFixed(2)}`);
    else if (bal?.keyLimit) out = meter('Key limit', 100 - 100 * bal.keyLeft / bal.keyLimit, `$${Number(bal.keyLeft).toFixed(2)} left of $${Number(bal.keyLimit).toFixed(2)}`);
    if (spend) notes.push(`<span title="Spent through ${esc(router)}: $${spend.month.cost.toFixed(2)} in 30 days${spend.month.unpriced ? ' (some requests had no price)' : ''}">$${spend.today.cost.toFixed(2)} today · $${spend.week.cost.toFixed(2)} this week</span>`);
    else if (provider.startsWith('openrouter') && !prefs().balance) notes.push('<button class="link" data-tool="balance">Show OpenRouter credit</button>');
    else if (bal && !out) notes.push(`OpenRouter did not give a balance${bal.creditsError ? ` (${bal.creditsError})` : ''}`);
    return out + `<span class="soft small">${notes.join('. ')}</span>`;
  }
  const money = v => '$' + (v < .01 ? v.toFixed(4) : v.toFixed(2));
  function costText(t) {
    const v = store.get('costs', {})[t.sid], setup = setupOf(t.profile);
    if (!prefs().cost) return '';
    if (kindOf(setup) === 'local') return localApp(setup)?.models.find(m => m.id === (t.model || localApp(setup).models[0].id))?.cloud ? '' : 'On this Mac, no charge';
    if (v === undefined) return '';
    return routerName(setupOf(t.profile)) ? `This chat: ${money(v)}` : `This chat: about ${money(v)} at API prices`;
  }
  function addCost(sid, usd) { const all = store.get('costs', {}); all[sid] = (all[sid] || 0) + usd; store.set('costs', all); }
  const repaint = () => { for (const t of tabs.values()) if (t.kind === 'chat') ChatView.paint(t); };
  /* after each reply: what it cost, and whether your router quietly used a different model */
  function tally(t, m) {
    const router = routerName(setupOf(t.profile));
    if (kindOf(setupOf(t.profile)) === 'local') return;
    if (!router) { addCost(t.sid, Math.max(0, (m.total_cost_usd || 0) - t.total)); t.total = m.total_cost_usd || 0; host({ op: 'tune', tab: t.id, usage: true }); return; }
    const since = t.since; delete asked['spend' + router];
    setTimeout(() => { host({ op: 'info', kind: 'turn', key: t.id, client: 'Profile: ' + router, since }); usage(t); }, 1500);
  }
  function info(what, key, data) {
    if (what === 'claude') { CLAUDE = data; if (data.limits) store.set('claudeFacts', data); }
    else if (what === 'spend') SPEND[key] = data;
    else if (what === 'balance') BAL[key] = data;
    else if (what === 'turn') {
      const t = tabs.get(key); if (!t || !data.requests) return;
      addCost(t.sid, data.cost);
      for (const s of data.swaps) ChatView.warn(t, `Your router answered with ${nice(s.used.split('/').pop())} (${s.used.split('/')[0]}), not ${nice(s.asked.split('/').pop())} (${s.asked.split('/')[0]}). The one you chose did not respond.`);
    }
    repaint();
  }

  /* ----- side questions (/btw): their own window, never saved as a chat ----- */
  function askSide(text) {
    const s = side; if (!s || !text) return false;
    if (s.busy) { toast('Wait for the answer first.'); return false; }
    const main = s.parent;
    if (!s.proc) { s.proc = true; host({ op: 'chat', tab: s.id, side: true, folder: main.cwd, profile: main.profile, model: main.model, effort: main.effort, title: main.title, ...(main.saved ? { resume: main.sid, fork: true } : { new: uuid() }) }); }
    s.q = text; s.a = ''; ChatView.you(s, text); ChatView.busy(s, true); s.newest.jump();
    host({ op: 'say', tab: s.id, texts: [text], title: main.title });
    return true;
  }
  function endSide() { if (side?.proc) host({ op: 'close', tab: side.id }); side = null; }
  function openSide(t, question) {
    endSide();
    side = { id: 'b' + (++made), side: true, parent: t, el: $('#sideBody'), first: true, proc: false, busy: false };
    ChatView.mountSide(side);
    ChatView.note(side, `A side question. Claude can see this chat but cannot use tools, and nothing here is added to it. ${prefs().btwSave ? 'What you ask is noted in memory.md in this folder, then the side chat is thrown away.' : 'It is thrown away when you close it.'}`);
    $('#sideBox').value = ''; $('#dlgSide').showModal(); $('#sideBox').focus();
    if (question) askSide(question);
  }
  function sideLive(m) {
    const s = side;
    if (m.type === 'assistant') s.a += (m.message?.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    if (m.type === 'result') {
      ChatView.busy(s, false);
      if (!s.a && typeof m.result === 'string') s.a = m.result;
      if (prefs().btwSave && s.a && !m.is_error) { host({ op: 'remember', folder: s.parent.cwd, title: s.parent.title, q: s.q, a: s.a, first: s.first }); s.first = false; }
    }
    ChatView.live(s, m);
  }
  /* side questions from the phone: they run behind, and are kept in the app's own folder so you can go back to them */
  const asides = new Map(), REST = 10 * 60000;
  const asideOf = tab => tab[0] === 'm' ? asides.get(tab.slice(1)) : null;
  function keepAside(s) { clearTimeout(s.saveT); s.saveT = 0; host({ op: 'aside', id: s.id, sid: s.sid, at: s.at, busy: s.busy, text: s.busy ? s.a + s.raw : '', turns: s.turns }); }
  function endAside(s, a) {
    clearInterval(s.beat); clearTimeout(s.restT); if (s.busy) { s.turns.at(-1).a = a || 'No answer came back.'; s.busy = false; keepAside(s); }
    s.restT = setTimeout(() => { if (s.busy) return; if (s.proc) host({ op: 'close', tab: s.tab }); asides.delete(s.id); }, REST); /* the next question starts it again, with what was said so far */
  }
  function remoteAside(sid, id, text, past, halt) {
    const c = chatFor(sid); let s = asides.get(id);
    if (halt) { if (!s?.busy) return 'closed'; host({ op: 'interrupt', tab: s.tab }); return 'ok'; }
    if (!c) return 'closed'; if (c.x) return 'moved';
    if (s?.busy || !s && past?.busy && past.fresh) return 'busy';
    if (s && past?.turns.length > s.turns.length) { if (s.proc) host({ op: 'close', tab: s.tab }); clearTimeout(s.restT); s = null; } /* another window carried it on */
    if (!s) asides.set(id, s = { id, tab: 'm' + id, sid: past?.sid || sid, at: past?.at || Date.now() / 1000, turns: (past?.turns || []).map(x => ({ q: x.q, a: x.a || '' })), proc: false });
    const main = source(c), said = s.proc ? '' : s.turns.map(x => `Me: ${x.q}\nYou: ${x.a}`).join('\n\n').slice(-20000);
    if (!s.proc) { s.proc = true; s.first = !s.turns.length; host({ op: 'chat', tab: s.tab, side: true, folder: main.cwd, profile: main.profile, model: main.model, effort: main.effort, title: main.title, ...(main.saved ? { resume: main.sid, fork: true } : { new: uuid() }) }); }
    clearTimeout(s.restT); s.parent = main; s.turns.push({ q: text, a: '' }); s.a = s.raw = ''; s.busy = true; keepAside(s);
    s.beat = setInterval(() => keepAside(s), 8000); /* so the phone can tell a quiet Claude from a closed app */
    host({ op: 'say', tab: s.tab, texts: [said ? `Earlier in this side question:\n\n${said}\n\nMy next question: ${text}` : text], title: main.title });
    return 'ok';
  }
  function asideLive(s, m) {
    if (m.type === 'control_request') return m.request?.subtype === 'can_use_tool' ? host({ op: 'answer', tab: s.tab, request: m.request_id, reply: { behavior: 'deny', message: 'This is a side question: answer without using tools.' } }) : host({ op: 'refuse', tab: s.tab, request: m.request_id });
    if (!s.busy || m.parent_tool_use_id) return;
    if (m.type === 'stream_event' && m.event?.delta?.type === 'text_delta') { s.raw += m.event.delta.text; s.saveT ||= setTimeout(() => keepAside(s), 500); }
    if (m.type === 'assistant') { const say = (m.message?.content || []).filter(b => b.type === 'text').map(b => b.text).join(''); if (say) { s.a += (s.a ? '\n\n' : '') + say; s.raw = ''; } }
    if (m.type === 'result') {
      const a = s.a || s.raw || (typeof m.result === 'string' ? m.result : '');
      if (prefs().btwSave && a && !m.is_error) { host({ op: 'remember', folder: s.parent.cwd, title: s.parent.title, q: s.turns.at(-1).q, a, first: s.first }); s.first = false; }
      endAside(s, a);
    }
  }
  const sendSide = () => { if (askSide($('#sideBox').value.trim())) $('#sideBox').value = ''; };
  $('#sideSend').addEventListener('click', sendSide);
  $('#sideBox').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendSide(); } });
  $('#dlgSide').addEventListener('close', endSide);

  /* ----- commands screen ----- */
  const when = stamp => { const d = new Date(stamp); return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  function load() { if (kind === 'app') host({ op: 'log' }); else host({ op: 'commands', sid: only || '', q: $('#cmdFind').value.trim() }); }
  function paint(total) {
    const q = $('#cmdFind').value.trim().toLowerCase(), list = kind === 'app' ? rows.filter(r => !q || (r.command + ' ' + r.title).toLowerCase().includes(q)) : rows;
    document.querySelectorAll('[data-cmd]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cmd === kind));
    $('#cmdOnly').innerHTML = kind === 'chats' && only ? `<button class="chip" data-tool="all">Only “${esc(chatFor(only)?.t || 'this chat')}” ×</button>` : '';
    $('#cmdNote').textContent = kind === 'app' ? `${list.length} started by this app, newest first.`
      : `${total ?? list.length} run by Claude inside your chats${total > list.length ? `, showing the newest ${list.length}. Search to narrow them` : ''}. Passwords and keys are blanked out.`;
    $('#cmdList').innerHTML = list.map((r, i) => `<article class="cmd"><header><span class="clip">${esc(r.title || 'Untitled chat')}</span><span class="soft small">${kind === 'app' ? `${esc(r.where === 'iterm' ? 'iTerm' : 'In the app')}, ${esc(profileName(r.profile))}, ` : ''}${when(r.ts)}</span></header>${r.why ? `<p class="soft small">${esc(r.why)}</p>` : ''}<pre>${esc(r.command || r.cmd)}</pre><div class="row2"><button class="plain" data-copy="${i}">Copy</button>${chatFor(r.sid) ? `<button class="plain" data-reopen="${i}">Open this chat</button>` : ''}<button class="plain" data-logs="${i}">Logs</button></div></article>`).join('') || '<p class="soft">Nothing here yet.</p>';
    rows.shown = list;
  }
  /* what a command changed, why, and where: worked out from the chat's own record */
  function showLogs(r) {
    const files = r.files || [];
    const head = `<p class="soft small">${when(r.ts)}${r.title ? ' · ' + esc(r.title) : ''}</p><pre>${esc(r.command || r.cmd || '')}</pre>`;
    const why = `<h3 class="small">Why</h3><p>${esc(r.reason || r.why || 'No reason was recorded for this command.')}</p>`;
    const what = files.length
      ? `<h3 class="small">What changed</h3><ul>${files.map(f => `<li><b>${esc(f.action === 'added' ? 'Added' : f.action === 'removed' ? 'Removed' : 'Amended')}</b> <code>${esc(f.path)}</code></li>`).join('')}</ul>`
      : '<h3 class="small">What changed</h3><p class="soft">No files were recorded as added or amended in the same step.</p>';
    const warn = r.touch === 'removed' ? '<p class="soft small">This command deletes or moves things. The exact paths are in the command above.</p>' : '';
    $('#logBody').innerHTML = head + why + what + warn;
    $('#dlgLogs').showModal();
  }
  function commandsFor(sid) { kind = 'chats'; only = sid; $('#cmdFind').value = ''; if (S.view === 'cmds') load(); else setView('cmds'); }

  /* ----- fresh information from disk ----- */
  const quiet = () => !document.querySelector('dialog[open]') && $('#ctx').hidden && !pull && !drag && !carry && !editing && !arranging && !document.activeElement?.matches('textarea,[contenteditable=true]');
  function update(data, folders) {
    let changed = false, added = false, homeless = false;
    const grown = folders ? Folders.taken(folders) : null; /* folders that were added, renamed, moved or deleted, here or in another window */
    for (const g of data) for (const raw of g.chats) {
      if (raw.said * 1000 <= (looked.get(raw.sid) || 0)) raw.new = 0; /* read while this list was being made */
      const id = 'c' + raw.k, old = C[id];
      if (old) { if (['n', 't', 'live', 'end', 'x', 'web', 'tab', 'page', 'new'].some(k => old[k] !== raw[k])) changed = true; if (old.f !== raw.f) homeless = true;
        Object.assign(old, raw, { id, pid: old.pid }); if (P[old.pid].name === g.p && P[old.pid].group === g.g) continue; }
      let p = projects.find(p => p.name === g.p && p.group === g.g);
      if (!p) { p = { id: 'p' + projects.length, name: g.p, group: g.g, about: ABOUT[g.p] || '', chats: [] }; projects.push(p); P[p.id] = p; if (!GROUPS.includes(g.g)) GROUPS.push(g.g); }
      changed = true;
      if (old) { const from = P[old.pid]; from.chats = from.chats.filter(c => c !== old); old.pid = p.id; p.chats.push(old); homeless = true; continue; } /* its folder has a new name, so it is another project now */
      const c = { ...raw, id, pid: p.id }; p.chats.push(c); C[id] = c; ALL.push(c); plant(c); added = true;
    }
    for (let i = projects.length; i--;) if (!projects[i].chats.length) projects.splice(i, 1);
    for (const p of projects) summarise(p);
    projects.sort((a, b) => a.d - b.d);
    for (const t of tabs.values()) { const c = chatFor(t.sid); if (!c) continue; t.title = c.t; if (t.kind === 'chat') { t.el.querySelector('.ctitle').textContent = c.t; if (!t.proc && t.n !== undefined && t.n !== c.n) host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit }); t.n = c.n; } }
    for (const sid of [...ran]) if (!chatFor(sid)?.live && ![...tabs.values()].some(t => t.sid === sid && t.proc)) ran.delete(sid);
    follow(); look();
    $('#status').textContent = `${ALL.length} chats. Checked ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`;
    const t = tabs.get(active); if (t?.kind === 'chat' && fronted()) usage(t);
    if (grown || homeless) { Folders.settle(grown, homeless); changed = true; }
    else if (added) { rebuild(); layout(); } else if (changed) sum(ROOT);
    if (changed) { drawNav(); if (quiet()) { if (!['cmds', 'term', 'appr'].includes(S.view)) render(); } }
    Approvals.scanned(); Approvals.paint();
  }

  /* ----- clicks ----- */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tab],[data-shut],[data-tool],[data-cmd],[data-copy],[data-reopen],[data-logs]'); if (!b) return;
    const d = b.dataset, t = tabs.get(active);
    if (d.tab) show(d.tab);
    else if (d.shut) shut(d.shut);
    else if (d.tool === 'copy') { host({ op: 'copy', text: t.command }); toast('Command copied.'); }
    else if (d.tool === 'ran') commandsFor(t.sid);
    else if (d.tool === 'iterm') { if (t.saved === false) toast('Send a first message, then this chat can be opened in iTerm.'); else toITerm(t, t, false); }
    else if (d.tool === 'pin') { const c = chatFor(t.sid); if (c) deskPin(c.id); else toast('You can add it once it has its first reply.'); }
    else if (d.tool === 'signin') Settings.open('setups', undefined, true);
    else if (d.tool === 'pinside') pinToggle('c' + t.sid);
    else if (d.tool === 'switch') swap(t);
    else if (d.tool === 'back') Approvals.back();
    else if (d.tool === 'fork') fork(t);
    else if (d.tool === 'close') shut(t.id);
    else if (d.tool === 'colours') Settings.open('chat');
    else if (d.tool === 'balance') Settings.open('usage');
    else if (d.tool === 'earlier') { t.limit *= 4; host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit }); }
    else if (d.tool === 'all') { only = null; load(); }
    else if (d.cmd) { kind = d.cmd; only = null; rows = []; paint(); load(); }
    else if (d.copy) { const r = rows.shown[+d.copy]; host({ op: 'copy', text: r.command || r.cmd }); toast('Command copied.'); }
    else if (d.reopen) { const r = rows.shown[+d.reopen]; open(chatFor(r.sid).id, { profile: r.profile }); }
    else if (d.logs) { showLogs(rows.shown[+d.logs]); }
  });
  $('#dlgAsk').addEventListener('close', () => { const v = $('#dlgAsk').returnValue; if (v !== '' && v !== 'cancel') asking[+v][1](); });
  $('#cmdFind').addEventListener('input', () => { if (kind === 'app') return paint(); clearTimeout(findT); findT = setTimeout(load, 250); });
  new ResizeObserver(() => { const t = tabs.get(active); if (t?.fit && S.view === 'term') t.fit.fit(); }).observe($('#terms'));

  /* ----- pick up where you left off: same screen, same chats open ----- */
  let saveT;
  function saveSession() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      const list = [...tabs.values()].filter(x => x.kind === 'chat' && x.sid).map(x => ({ sid: x.sid, title: x.title, cwd: x.cwd, folder: x.folder, profile: x.profile, mode: x.mode, only: x.only, saved: x.saved, compact: x.compact !== defaults(x.profile).compact ? x.compact : undefined }));
      store.set('session', { view: S.view, tabs: list, active: tabs.get(active)?.sid || '' });
    }, 300);
  }
  function restoreSession() {
    const s = store.get('session', null); if (!s) return;
    for (const x of s.tabs || []) {
      const c = chatFor(x.sid); if (!c || c.x || x.fork) continue; /* before 1.7 an unsent fork was only a tab, never a chat */
      talk({ title: x.title || c.t, sid: x.sid, cwd: x.cwd || c.cwd, folder: x.folder || c.f, profile: x.profile || resumeProfile(c), only: x.only || c.only, n: c.n, mode: x.mode, saved: x.saved !== false, fresh: x.saved === false, ...(x.compact === undefined ? {} : { compact: x.compact }) });
    }
    const back = s.view === 'term' ? (tabs.size ? 'term' : 'graph') : s.view === 'tree' ? 'appr' : s.view || 'graph';
    if (back === 'term') { const t = [...tabs.values()].find(x => x.sid === s.active) || [...tabs.values()].pop(); if (t) show(t.id); }
    else if (S.view !== back) setView(back);
  }
  requestAnimationFrame(() => requestAnimationFrame(restoreSession));

  return {
    renew() { for (const t of tabs.values()) if (t.kind === 'chat') t.renew = t.proc; }, /* read again when Claude next starts */
    ask, open, newChat, draw, marks, show, saveSession, commandsFor, update, submit, interrupt, helper, windows,
    setSetup: there(setSetup, v => ({ profile: v })), setMode: there(setMode, v => ({ mode: v })), tune: there(tune, v => v),
    relayed(n, ok, why) { relays.get(n)?.(ok, why); relays.delete(n); },
    repaint, usageHtml, filled, costText, info,
    /* files dropped or pasted: the Mac side sends where they are */
    dropping(on) { $('#terms').classList.toggle('dropping', on && fronted()); },
    attach(paths) { const t = tabs.get(active); if (!fronted() || t?.kind !== 'chat') return toast('Open a chat first, then drop files into it.'); if (paths.length) t.addFiles(paths); },
    pasteText(text) { if (document.activeElement?.matches('textarea,input')) document.execCommand('insertText', false, text); },
    renamed(sid, name) {
      const c = chatFor(sid); if (c) c.t = name;
      for (const t of tabs.values()) if (t.sid === sid) { t.title = name; const head = t.el.querySelector('.ctitle'); if (head) head.textContent = name; }
      marks(); if (!['cmds', 'term', 'appr'].includes(S.view)) render(); Approvals.paint(); toast('Renamed, here and in Claude Code.');
    },
    /* a chat that started while signed out picks the new sign-in up with its next message */
    signedIn() { for (const t of tabs.values()) if (t.kind === 'chat' && !t.busy && setupOf(t.profile)?.family === 'claude') halt(t); delete asked.claudeclaude; repaint(); },
    /* called by the Mac side for messages that came from the phone */
    remoteOpen(sid) {
      const find = () => [...tabs.values()].find(x => x.sid === sid), old = find(), c = chatFor(sid);
      if (old) return old.kind === 'chat' ? old.mirror ? 'mirror' : 'ok' : 'terminal';
      if (!c) return 'closed';
      if (c.x) return 'moved';
      behind(() => open(c.id));
      publishRemote();
      return find()?.mirror ? 'mirror' : 'ok';
    },
    remoteStop(sid, agent) {
      const t = remoteTab(sid); if (!t) return 'closed'; if (t.mirror) return 'mirror';
      if (agent) return Agents.stop(t, agent) ? 'ok' : 'bad';
      interrupt(t); return 'ok';
    },
    remoteNow(sid) { const t = remoteTab(sid); if (!t) return 'closed'; if (t.mirror) return 'mirror'; sendNow(t); return 'ok'; }, /* nothing waiting any more: Claude already has it */
    remotePin(sid, on, top) { const c = chatFor(sid); if (!c) return 'closed';
      if (top) { if (isTopped(c.id) !== on) { if (on && TOPS.length >= topMax()) return 'full'; topToggle(c.id); } }
      else if (PHONEPINS.sync) { if (isPinned(c.id) !== on) pinToggle(c.id); }
      else { PHONEPINS.list = phonePinned().filter(id => id !== c.id); if (on) PHONEPINS.list.push(c.id); store.set('phonePins', PHONEPINS); }
      publishRemote(); return 'ok'; },
    remoteForkable(sid) { const c = chatFor(sid); return !c ? { code: 'closed' } : c.x ? { code: 'moved' } : { code: 'ok', folder: c.cwd }; },
    async remoteFork(sid, name, text, files = []) {
      const c = chatFor(sid); if (!c) return { code: 'closed' };
      const t = await copyOf(source(c), name || `${c.t} (fork)`, {}, behind); if (!t) return { code: 'failed' };
      if (text || files.length) submit(t, ChatView.withFiles(text, files), () => {}, files.filter(ChatView.isPicture), ChatView.canSee(t) === true);
      publishRemote();
      return { code: 'ok', sid: t.sid };
    },
    forked(sid, ok) { forks.get(sid)?.(ok); forks.delete(sid); },
    /* pins are shared by every window and the phone */
    pins(list) { STATE.pinned = list; PINS.splice(0, PINS.length, ...list); drawNav(); repaint(); publishRemote(); },
    topPins(list) { STATE.topPins = list; TOPS.splice(0, TOPS.length, ...list); drawNav(); publishRemote(); }, /* another window moved one */
    topSync(now) { Object.assign(TOPSYNC, now); publishRemote(); Settings.paint(); },
    woke(found) { toast(found ? 'Brought that window to the front.' : 'That copy is in iTerm or another app, so it cannot be brought forward from here. Stop it there, then send again.'); },
    phonePins(now) { Object.assign(PHONEPINS, now); STATE.phonePins = now; publishRemote(); Settings.paint(); },
    sendNow, providerDown,
    /* can this chat take a message from the phone, and which folder do its files belong in? */
    remoteReady(sid, text) {
      const code = this.remoteOpen(sid), t = remoteTab(sid); if (code !== 'ok' || !t) return { code: code === 'ok' ? 'closed' : code };
      if (!t.proc && !t.sure && chatFor(t.sid)?.live && !ran.has(t.sid)) return { code: 'elsewhere' };
      return { code: 'ok', folder: t.cwd };
    },
    /* nothing running, waiting or half open: safe to restart for an update */
    resting: () => !askingList().length && ![...asides.values()].some(s => s.busy) && !document.querySelector('dialog[open]') && ![...tabs.values()].some(t => t.busy || t.kind !== 'chat' && !t.done || t.kind === 'chat' && Agents.summary(t).some(a => a.state === 'running')),
    restart() { [...tabs.values()].some(t => t.busy) ? ask('Claude is still working', 'Restarting stops it. Your chats are kept.', [['Restart anyway', () => host({ op: 'relaunch' })]]) : host({ op: 'relaunch' }); },
    newVersion() { ask('A new version of Orrelis is installed', 'It starts working when Orrelis reopens. Your chats are kept, but anything Claude is doing right now stops.', [['Reopen now', () => host({ op: 'relaunch' })]]); },
    remoteSayBySid(sid, text, files = [], pics = [], before = []) {
      const { code } = this.remoteReady(sid, text); if (code !== 'ok') return code;
      const t = remoteTab(sid); let taken = false; t.pending.push(...before);
      submit(t, ChatView.withFiles(text, files), () => { taken = true; }, [...pics, ...files.filter(ChatView.isPicture)], ChatView.canSee(t) === true);
      return taken ? 'ok' : 'elsewhere';
    },
    /* the phone's setup, model and effort buttons: only values this chat's own pop-up offers are accepted */
    remoteTune(sid, patch) {
      const opened = this.remoteOpen(sid); if (opened !== 'ok') return opened;
      const t = [...tabs.values()].find(x => x.kind === 'chat' && x.sid === sid);
      if (!t) return 'closed';
      if (t.mirror) return 'mirror';
      if (patch.profile !== undefined && patch.profile !== t.profile) {
        if (!PROFILES.some(p => p.id === patch.profile)) return 'bad';
        if (t.busy) return 'busy'; /* switching setups stops the running chat */
        setSetup(t, patch.profile);
      }
      if (patch.model !== undefined) {
        const ok = patch.model === '' || ChatView.choices(t).flatMap(g => g[1]).some(m => m[0] === patch.model);
        if (!ok) return 'bad';
        tune(t, { model: patch.model });
      }
      if (patch.effort !== undefined) {
        if (!ChatView.EFFORTS.some(e => e[0] === patch.effort)) return 'bad';
        tune(t, { effort: patch.effort });
      }
      if (patch.mode !== undefined) {
        if (!ChatView.MODES.some(m => m[0] === patch.mode)) return 'bad';
        setMode(t, patch.mode); ChatView.paint(t);
      }
      if (patch.compact !== undefined) { const n = +patch.compact; if (n && !(n >= 1e5 && n <= 1e6)) return 'bad'; tune(t, { compact: n }); }
      if (patch.ultracode !== undefined) {
        if (setupOf(t.profile)?.family !== 'claude') return 'bad';
        tune(t, { ultracode: patch.ultracode === 'true' });
      }
      publishRemote();
      return 'ok';
    },
    remoteKnows: folder => ALL.some(c => c.cwd === folder),
    remoteNew(folder, profile, text, files = []) {
      const known = ALL.find(c => c.cwd === folder); if (!known) return false;
      const id = newChat({ folder: known.f, profile: profile || chosen(P[known.pid].name), mode: 'auto', where: 'app' }, true);
      const t = tabs.get(id); if (!t) return false;
      submit(t, ChatView.withFiles(text, files), () => {}, files.filter(ChatView.isPicture), ChatView.canSee(t) === true);
      return true;
    },
    /* for the Approvals tab: open a chat without leaving it, put one away, and list what is open */
    openHere(chatId, tabId) {
      const was = active; hold = true;
      try { if (tabs.has(tabId)) show(tabId); else open(chatId); } finally { hold = false; }
      const t = tabs.get(active), c = C[chatId]; return t?.kind === 'chat' && (t.id === tabId || t.sid === c?.sid) ? t.id : (active = was, null);
    },
    drop(id, back) { const t = tabs.get(id); if (!t) return; remove(t); if (tabs.has(back)) active = back; draw(); },
    all: () => [...tabs.values()],
    remoteAside, side: openSide, forkFrom, peeked, active: () => active,
    asking: askingList,
    answer(id, request, v, from, answers) {
      const t = tabs.get(id); if (!t) return;
      const w = askingList().find(a => a.tab === id && a.request === request);
      ChatView.answer(t, request, v, from, answers);
      if (!w) return;
      const all = store.get('approvals', []);
      all.unshift({ ts: new Date().toISOString(), title: w.title, text: w.text, verdict: v });
      store.set('approvals', all.slice(0, 40));
      marks();
    },
    claudeModels: () => CLAUDE?.models?.length ? CLAUDE.models : null,
    limits(all) { CLAUDE = { ...CLAUDE, why: undefined, limits: { five_hour: all.five_hour, seven_day: all.seven_day } }; store.set('claudeFacts', CLAUDE); repaint(); },
    usageAgain() { for (const k of Object.keys(asked)) delete asked[k]; const t = tabs.get(active); if (t?.kind === 'chat') usage(t); repaint(); },
    setups(list) {
      SETUPS.splice(0, SETUPS.length, ...list); PROFILES.splice(0, PROFILES.length, ...list.filter(p => !p.hidden));
      for (const t of tabs.values()) if (t.kind === 'chat') ChatView.repaintSetups(t);
      drawNav(); Settings.paint();
    },
    /* Ollama and LM Studio: what is running and what is in them, whenever a list that shows them opens */
    local(list) {
      ROUTER.local = list; const names = [...new Set([...store.get('localModels', []), ...list.flatMap(s => s.models.filter(m => !m.cloud).map(m => m.id))])].slice(-200);
      if (names.length !== store.get('localModels', []).length) store.set('localModels', names);
      repaint(); ChatView.recheck(); Settings.found(); publishRemote();
    },
    drawCommands() { paint(); load(); },
    /* called by the Mac side */
    data(id, b64) { tabs.get(id)?.term?.write(Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))); },
    started(id, command) { const t = tabs.get(id); if (t) { t.command = command; if (S.view === 'term' && t.kind === 'term') draw(); } },
    history(id, data) { const t = tabs.get(id); if (t?.kind === 'chat' && !t.busy) ChatView.load(t, data); },
    chat(id, m) {
      if (side?.id === id) return sideLive(m);
      const aside = asideOf(id); if (aside) return asideLive(aside, m);
      const t = tabs.get(id); if (!t || t.kind !== 'chat') return;
      t.lastAt = Date.now(); t.quietTold = false; /* any word from Claude ends a quiet spell */
      /* a copy gets its own id; follow it */
      if (m.type === 'system' && m.subtype === 'init' && m.session_id && m.session_id !== t.sid) { t.was = [...(t.was || []), t.sid]; t.sid = m.session_id; ran.add(t.sid); t.only = storeOf(setupOf(t.profile)); }
      if (m.type === 'assistant' || m.type === 'result') t.saved = true;
      if (m.type === 'command_lifecycle') { if (m.state !== 'queued') taken(t, m.command_uuid); return; }
      /* a queued message, or an agent reporting back, starts Claude again by itself */
      if (!t.busy && m.type === 'stream_event' && !m.parent_tool_use_id && m.event?.type === 'message_start') { ChatView.busy(t, true); marks(); redraw(); }
      if (m.type === 'result') { clearTimeout(t.freeT); t.freeT = setTimeout(() => { if (!t.busy) taken(t); }, 4000); ChatView.busy(t, false); tally(t, m); const c = chatFor(t.sid); if (c) c.new = 1; } /* marks() below clears it if you are looking */
      ChatView.live(t, m);
      if (['control_request', 'control_cancel_request', 'result'].includes(m.type)) marks();
      if (m.type === 'result') redraw();
    },
    shell(id, n, output, code) {
      const t = tabs.get(id); if (!t) return; const el = t.log.querySelector(`[data-shell="${n}"]`); if (!el) return;
      el.insertAdjacentHTML('beforeend', `<details class="out${code ? ' bad' : ''}" open><summary>${code ? 'Did not work' : 'Result'}</summary><pre>${esc(output || '(no output)')}</pre></details>`);
      const command = el.querySelector('.run').textContent.slice(2);
      t.ranHere = (t.ranHere || []).map(r => r.n === n ? { ...r, output: (output || '(no output)').slice(-3000), failed: !!code } : r); marks();
      t.pending.push(`<bash-input>${command}</bash-input>\n<bash-stdout>${output.slice(0, 8000)}</bash-stdout>`);
    },
    ended(id, code, why) {
      const aside = asideOf(id); if (aside) { aside.proc = false; return endAside(aside, aside.a + aside.raw || `Claude closed before it answered. ${why || ''}`); }
      if (side?.id === id) { side.proc = false; ChatView.busy(side, false); if (code || why) ChatView.note(side, `It closed unexpectedly. ${why || ''}`); return; }
      const t = tabs.get(id); if (!t) return;
      if (t.kind === 'term') { t.done = true; t.term.write(`\r\n\x1b[2m[This chat has closed${code ? `, code ${code}` : ''}]\x1b[0m\r\n`); }
      else { if (!t.proc) return; t.proc = false; taken(t); t.asks.clear(); ChatView.busy(t, false); Agents.settled(t); if (code || why) ChatView.note(t, `Claude closed unexpectedly. ${why || ''} Your next message starts it again.`); }
      if (fronted()) marks(); else { badge(); drawNav(); }
    },
    failed(id, message) {
      const aside = asideOf(id); if (aside) { aside.proc = false; return endAside(aside, message); }
      if (side?.id === id) { side.proc = false; ChatView.busy(side, false); ChatView.note(side, message); }
      const t = tabs.get(id); if (t) { if (t.kind === 'term') { t.done = true; t.term.write(`\r\n${message}\r\n`); } else { t.proc = false; ChatView.busy(t, false); ChatView.note(t, message); providerDown(t, message); } marks(); }
      toast(message);
    },
    said(message) { toast(message); },
    logged(list) { if (kind !== 'app') return; rows = list; paint(); },
    listed(result) { if (kind !== 'chats') return; rows = result.rows; paint(result.total); },
    picked(folder) { pickedFolder(folder); },
    closeActive() { if ($('#dlgSide').open) return $('#dlgSide').close(); if (Approvals.tab()) return Approvals.back(); if (S.view === 'term' && active) shut(active); },
    text(id = active) { const t = id === side?.id ? side : tabs.get(id); if (!t) return ''; if (t.kind !== 'term') return t.log.innerText; const b = t.term.buffer.active; return Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true)).join('\n').trim(); },
    tabs: () => [...tabs.values()].map(({ id, kind, title, command, done, sid, busy, proc, saved }) => ({ id, kind, title, command, done, sid, busy, proc, saved })),
    look, working,
    activeSid: () => tabs.get(active)?.sid || '',
    forkChat: () => { const t = tabs.get(active); if (t?.kind === 'chat') fork(t); },
    tab: id => tabs.get(id),
    sideTab: () => side,
  };
})();
