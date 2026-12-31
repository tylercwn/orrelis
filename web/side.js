/* ---------- The sidebar: movable boxes, recent chats, pinned chats and anything waiting for you ---------- */
const SIDE = Object.assign({ order: ['spaces', 'projects', 'setups', 'recent', 'pinned'], pinOrder: [], names: {}, recent: 5, words: 3, off: [], closed: [] }, store.get('sidebar', {}));
const PINS = store.get('pinned', []);
/* the phone shows these same pins, or keeps a list of its own */
const PHONEPINS = Object.assign({ sync: true, list: null }, store.get('phonePins', {}));
/* chats pinned to the top of the sidebar, in a grid of up to ten. One list in one file, so every window and the phone agree */
const TOPS = store.get('topPins', []);
const TOPSYNC = Object.assign({ sync: true }, store.get('topSync', {}));
if (!SIDE.order.includes('top')) { const at = SIDE.order.indexOf('recent'); SIDE.order.splice(at < 0 ? 0 : at, 0, 'top'); }
const phonePinned = () => PHONEPINS.sync ? PINS : PHONEPINS.list || [];
function syncPins(on) { PHONEPINS.sync = on; if (!on) PHONEPINS.list ||= [...PINS]; store.set('phonePins', PHONEPINS); }
/* what a chat's name shows in the sidebar: its start, its end, or both with dots between */
const firstWords = (s, n) => { const w = String(s).split(/\s+/).filter(Boolean); return w.length > n ? w.slice(0, n).join(' ') + '…' : s; };
const tailWords = (s, n) => { const w = String(s).split(/\s+/).filter(Boolean); return w.length > n ? w.slice(-n).join(' ') : s; };
const titleParts = s => { const style = SIDE.titleStyle || 'both';
  if (style === 'end') return { head: '', tail: tailWords(s, 3) };
  if (style === 'start') return { head: s, tail: '' };
  return { head: firstWords(s, 3), tail: tailWords(s, 3) };
};
const BOXES = { spaces: 'Spaces', projects: 'Recent projects', setups: 'Set ups', top: 'Pinned to top', recent: 'Recents', pinned: 'Pinned chats' };
const DOTS = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="3" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="8" cy="13" r="1.4"/></svg>';
const BROWSER = { chrome: 'the Claude Chrome extension', playwright: 'the Playwright extension' };
let gripping = null;

const saveSide = () => { store.set('sidebar', SIDE); drawNav(); };
const isPinned = id => PINS.includes(id);
function pinToggle(id) {
  if (!C[id]) return toast('You can pin it once it has its first reply.');
  const i = PINS.indexOf(id);
  if (i < 0) PINS.push(id); else PINS.splice(i, 1);
  store.set('pinned', PINS); drawNav(); App.repaint(); toast(i < 0 ? 'Pinned to the sidebar.' : 'Unpinned.');
}
/* the grid at the top: separate from Pin chat, which puts a chat in its folder's box */
const topMax = () => SIDE.topMax || 10;
const isTopped = id => TOPS.includes(id);
function topToggle(id) {
  if (!C[id]) return toast('You can pin it once it has its first reply.');
  const i = TOPS.indexOf(id);
  if (i >= 0) TOPS.splice(i, 1);
  else if (TOPS.length >= topMax()) return toast(`Pinned to top already holds ${TOPS.length}. Unpin one first, or raise the number in Settings.`);
  else TOPS.push(id);
  store.set('topPins', TOPS); drawNav(); toast(i < 0 ? 'Pinned to the top.' : 'Removed from the top.');
}
const syncTopPins = on => { TOPSYNC.sync = on; store.set('topSync', TOPSYNC); publishRemote(); };
/* renames the chat in Claude Code as well, so it has the same name everywhere */
function renameChat(id) { const c = C[id]; if (c) askName(c.t, name => host({ op: 'rename', sid: c.sid, name })); }
/* a fresh chat in the same folder, with the setup that project usually starts with */
function newBeside(id) { const c = C[id]; if (c.x) return toast('This folder has moved or been deleted.'); App.newChat({ folder: c.f, profile: chosen(P[c.pid]?.name || ''), where: 'app' }, true); }
const goToTab = id => host({ op: 'browsertab', id: C[id].tab || '', page: C[id].page || '' });
function chatMenu(id, button) {
  const r = button.getBoundingClientRect();
  popMenu([...(BROWSER[C[id]?.web] ? [['Go to browser tab', () => goToTab(id)]] : []), [isPinned(id) ? 'Unpin chat' : 'Pin chat', () => pinToggle(id)], [isTopped(id) ? 'Remove from the top' : 'Pin to top', () => topToggle(id)], ['Rename', () => renameChat(id)], ['Fork', () => App.forkFrom(id)],
    ['New chat in this folder', () => newBeside(id)], ['Open in Finder', () => host({ op: 'folder', path: C[id].cwd })], ['Open in iTerm', () => App.open(id, { where: 'iterm' })]], r.left, r.bottom + 4);
}
/* a dot, orange for Claude's Chrome extension and red for Playwright. A click brings that tab to the front; the three-dot menu does the same. */
function webIcon(c) {
  if (!BROWSER[c.web]) return '';
  const site = (c.page || '').replace(/^https?:\/\//, '').split('/')[0], say = `Using ${BROWSER[c.web]}${site ? ` on ${site}` : ''}. Click to go to the tab.`;
  return `<i class="lamp webb ${c.web}" data-web="${esc(c.id)}" title="${esc(say)}"></i>`;
}
/* pinned boxes are narrow, so a chat is known by the end of its name */
const lastWords = (s, n) => { const w = s.split(/\s+/).filter(x => /[\p{L}\p{N}]/u.test(x)); return w.length > n ? '…' + w.slice(-n).join(' ') : s; };

function askRow(a) {
  const id = `${a.tab}|${esc(a.request)}`;
  return `<div class="navask">${Explain.html(a.why)}<span class="small clip" title="${esc(a.text)}">${esc(a.text)}</span><div>${a.quick ? `<button class="primary" data-yes="${id}">Allow</button><button class="plain" data-no="${id}">Deny</button>` : `<button class="primary" data-goto="${a.tab}">Open to answer</button>`}</div></div>`;
}
const activeSid = () => { try { return App.activeSid(); } catch (e) { return ''; } };
const openSids = () => { try { return new Set(App.tabs().filter(x => x.kind === 'chat').map(x => x.sid)); } catch (e) { return new Set(); } };
function navChat(c, label, waiting) {
  const asks = waiting.filter(a => a.sid === c.sid).map(askRow).join('');
  const on = activeSid() === c.sid, opened = on || openSids().has(c.sid);
  const parts = titleParts(label);
  const row = `<div class="navrow"><button class="item${opened ? ' opened' : ''}${on ? ' on' : ''}" data-open="${esc(c.id)}" title="${esc(c.t)}"${on ? ' aria-current="true"' : ''}>${lamp(c)}${webIcon(c)}${parts.head ? `<span class="grow clip">${esc(parts.head)}</span>` : ''}${parts.tail ? `<span class="tail clip">${esc(parts.tail)}</span>` : ''}</button><button class="moreb" data-more="${esc(c.id)}" aria-haspopup="menu" aria-label="Options for ${esc(c.t)}" title="Options">${DOTS}</button></div>`;
  return asks ? `<section class="navgroup" aria-label="${esc(c.t)} is waiting">${row}${asks}</section>` : row; /* the box shows which chat is asking */
}
const boxes = (level, list) => `<div class="boxes" data-level="${level}">${list.map(([key, name, html]) => `<div class="gap" data-key="${esc(key)}"><button class="grip" aria-label="Move ${esc(name)} up or down" title="Drag to move the box below">≡</button></div><section class="box" data-key="${esc(key)}">${html}</section>`).join('')}</div>`;

function drawRecent(waiting) {
  /* the number in Settings is the limit. Only chats waiting for an answer go past it, and open ones too if you switch that on */
  const asking = new Set(waiting.map(a => a.sid)), opened = prefs().openChats ? openSids() : new Set(), first = new Set([...asking, ...opened]);
  const rows = [...ALL].sort((a, b) => first.has(b.sid) - first.has(a.sid) || a.d - b.d).slice(0, Math.max(SIDE.recent, first.size));
  /* a brand-new chat that is asking before it has been read from disk */
  const unsaved = waiting.filter(a => !C['c' + a.sid]).map(a => `<section class="navgroup" aria-label="${esc(a.title)} is waiting"><div class="navrow"><button class="item" data-goto="${a.tab}"><i class="lamp" style="--c:var(--d-ask,var(--warn))"></i><span class="grow clip">${esc(a.title)}</span></button></div>${askRow(a)}</section>`).join('');
  return unsaved + rows.map(c => navChat(c, c.t, waiting)).join('');
}
function drawPinned(waiting) {
  const groups = new Map();
  for (const id of PINS) if (C[id]) groups.set(C[id].f, [...(groups.get(C[id].f) || []), C[id]]);
  if (!groups.size) return '<p class="soft small none2">Press the three dots beside a chat, then Pin chat.</p>';
  const order = [...SIDE.pinOrder.filter(f => groups.has(f)), ...[...groups.keys()].filter(f => !SIDE.pinOrder.includes(f))];
  return boxes('pin', order.map(f => { const name = SIDE.names[f] || tail(f);
    return [f, name, `<h3 class="pname" title="${esc(f)}"><button type="button" class="fname clip" data-folder="${esc(f)}">${esc(name)}</button><button class="pencil" data-rename="${esc(f)}" aria-label="Rename ${esc(name)}">✎</button></h3>${groups.get(f).map(c => navChat(c, lastWords(c.t, SIDE.words), waiting)).join('')}`]; }));
}

/* what you have pinned to the top: two across, and only the ones that are there. A long name shows where it starts on one line and where it ends on the next, so two chats are easy to tell apart */
const splitTop = s => {
  const text = String(s).trim(), words = text.split(/\s+/), style = SIDE.titleStyle || 'both';
  const tail = () => { let b = '', last = 0;
    for (const w of [...words].reverse()) { if ((b ? w + ' ' + b : w).length > 14) break; b = b ? w + ' ' + b : w; last++; }
    return b; };
  if (style === 'start' || text.length <= 20 || words.length < 3) return { a: text, b: style === 'end' && text.length > 20 ? tail() : '' };
  let a = '', first = 0;
  for (const w of words) { if ((a ? a + ' ' + w : w).length > 10) break; a = a ? a + ' ' + w : w; first++; }
  let b = '', last = 0;
  for (const w of [...words].reverse()) { if (last >= words.length - first) break; if ((b ? w + ' ' + b : w).length > 14) break; b = b ? w + ' ' + b : w; last++; }
  return style === 'end' ? { a: tail(), b: '' } : b ? { a: a + '…', b } : { a: text, b: '' };
};
/* a narrow sidebar cuts the end line: drop its first words until it fits, so no letters are half shown */
function fitTops() {
  document.querySelectorAll('#nav .topcard .tend').forEach(el => {
    let words = el.textContent.trim().split(/\s+/);
    for (let i = 0; i < 6 && el.scrollWidth > el.clientWidth && words.length > 1; i++) { words.shift(); el.textContent = words.join(' '); }
  });
}
function drawTop() {
  const list = TOPS.filter(id => C[id]).slice(0, topMax()).map(id => C[id]);
  if (!list.length) return '';
  return `<div class="topgrid">${list.map(c => { const n = splitTop(c.t);
    return `<div class="topcard${activeSid() === c.sid ? ' on' : ''}" title="${esc(c.t)} · ${esc(c.f)}"><button type="button" class="topen" data-open="${esc(c.id)}">${lamp(c)}<span class="tname"><b class="tstart">${esc(n.a)}</b>${n.b ? `<b class="tend">${esc(n.b)}</b>` : ''}<span class="tmeta">${esc(tail(c.f))}</span></span></button><button type="button" class="topmore" data-more="${esc(c.id)}" title="Options" aria-label="Options for ${esc(c.t)}" aria-haspopup="menu">✎</button></div>`; }).join('')}</div>`;
}

function drawNav() {
  const nav = $('#nav');
  if (gripping || nav.querySelector('input.rename')) return;
  const waiting = typeof App === 'undefined' ? [] : App.asking(), n = g => projects.filter(p => !g || p.group === g).length, topHtml = drawTop();
  const body = {
    top: () => topHtml,
    spaces: () => [null, ...GROUPS].map(g => `<button class="item" data-space="${esc(g || '')}" aria-current="${S.space === g}"><span class="grow clip">${esc(g || 'All work')}</span><span class="num">${n(g)}</span></button>`).join(''),
    projects: () => projects.slice(0, 6).map(p => `<button class="item" data-project="${p.id}" aria-current="${S.view === 'project' && S.sel === p.id}">${lamp(p.chats)}<span class="grow clip">${esc(p.name)}</span></button>`).join(''),
    setups: () => PROFILES.map(m => `<button class="item" data-sel="m:${esc(m.id)}"><span class="grow clip">${esc(m.name)}</span>${m.id === chosen() ? '<span class="num">Usual</span>' : ''}</button>`).join(''),
    recent: () => drawRecent(waiting),
    pinned: () => drawPinned(waiting),
  };
  const keys = [...SIDE.order.filter(k => body[k]), ...Object.keys(body).filter(k => !SIDE.order.includes(k))].filter(k => !SIDE.off.includes(k) && !(k === 'top' && !topHtml));
  /* something waiting is never hidden, even if Recents is switched off */
  if (waiting.length && !keys.includes('recent')) keys.unshift('recent');
  const top = nav.scrollTop;
  nav.innerHTML = boxes('top', keys.map(k => [k, BOXES[k], `<h2>${BOXES[k]}</h2>${body[k]()}`]));
  addFolds(); fitTops();
  nav.scrollTop = top;
}

/* a triangle by every heading folds that box away; its key is remembered */
function addFolds() {
  document.querySelectorAll('#nav .box').forEach(sec => {
    const head = sec.querySelector(':scope > h2, :scope > h3'); if (!head) return;
    const key = (sec.dataset.level === 'pin' ? 'pin:' : '') + sec.dataset.key;
    if (!head.querySelector('.fold')) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'fold'; b.textContent = '▾';
      head.appendChild(b);
    }
    const closed = SIDE.closed.includes(key);
    sec.classList.toggle('folded', closed);
    [...sec.children].forEach(n => { if (n !== head) n.hidden = closed; });
    head.querySelector('.fold').setAttribute('aria-expanded', String(!closed));
    head.querySelector('.fold').setAttribute('aria-label', `${closed ? 'Show' : 'Hide'} what is in ${head.textContent.trim()}`);
  });
}

/* ----- moving boxes ----- */
const boxesIn = list => [...list.children].filter(x => x.classList.contains('box'));
function moveBox(list, key, to) {
  const rest = boxesIn(list).map(b => b.dataset.key).filter(k => k !== key);
  rest.splice(to, 0, key);
  if (list.dataset.level === 'pin') SIDE.pinOrder = rest; else SIDE.order = [...rest, ...SIDE.order.filter(k => !rest.includes(k))];
  store.set('sidebar', SIDE);
}
$('#nav').addEventListener('pointerdown', e => {
  const grip = e.target.closest('.grip'); if (!grip || e.button) return;
  e.preventDefault();
  const list = grip.parentElement.parentElement, key = grip.parentElement.dataset.key;
  gripping = { list, key, to: null };
  boxesIn(list).find(b => b.dataset.key === key).classList.add('lifting');
});
addEventListener('pointermove', e => {
  if (!gripping) return;
  const all = boxesIn(gripping.list), others = all.filter(b => b.dataset.key !== gripping.key);
  gripping.to = others.filter(b => { const r = b.getBoundingClientRect(); return r.top + r.height / 2 < e.clientY; }).length;
  all.forEach(b => b.classList.remove('dropbefore', 'dropafter'));
  if (others[gripping.to]) others[gripping.to].classList.add('dropbefore'); else others.at(-1)?.classList.add('dropafter');
});
addEventListener('pointerup', () => {
  if (!gripping) return;
  const { list, key, to } = gripping; gripping = null;
  if (to !== null) moveBox(list, key, to);
  drawNav();
});
$('#nav').addEventListener('click', e => {
  const f = e.target.closest('.fold'); if (!f) return;
  e.preventDefault(); e.stopPropagation();
  const sec = f.closest('.box'), key = (sec.dataset.level === 'pin' ? 'pin:' : '') + sec.dataset.key;
  const i = SIDE.closed.indexOf(key);
  if (i < 0) SIDE.closed.push(key); else SIDE.closed.splice(i, 1);
  store.set('sidebar', SIDE);
  const from = sec.offsetHeight; addFolds(); const to = sec.offsetHeight;
  if (calm || from === to) return;
  if (to < from) [...sec.children].slice(1).forEach(k => { k.hidden = false; }); /* stays visible while it folds away */
  sec.style.overflow = 'hidden';
  sec.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 240, easing: 'cubic-bezier(.32,.72,0,1)' }).onfinish = () => { sec.style.overflow = ''; if (sec.isConnected) addFolds(); };
});
$('#nav').addEventListener('keydown', e => {
  const grip = e.target.closest('.grip'); if (!grip || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  const list = grip.parentElement.parentElement, key = grip.parentElement.dataset.key, keys = boxesIn(list).map(b => b.dataset.key);
  moveBox(list, key, clamp(keys.indexOf(key) + (e.key === 'ArrowUp' ? -1 : 1), 0, keys.length - 1));
  drawNav();
  [...$('#nav').querySelectorAll(`[data-level="${list.dataset.level}"] > .gap`)].find(g => g.dataset.key === key)?.firstChild.focus();
});

/* ----- renaming a pinned folder's box (only its label here; the folder itself is untouched) ----- */
function startRename(button) {
  const folder = button.dataset.rename, head = button.parentElement;
  head.innerHTML = `<input class="rename" value="${esc(SIDE.names[folder] || tail(folder))}" maxlength="40" aria-label="Name shown in the sidebar">`;
  const input = head.firstChild; let done = false;
  const finish = keep => {
    if (done) return; done = true;
    const value = input.value.trim();
    if (keep) { if (value && value !== tail(folder)) SIDE.names[folder] = value; else delete SIDE.names[folder]; store.set('sidebar', SIDE); }
    input.remove(); drawNav();
  };
  input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
  input.addEventListener('blur', () => finish(true));
  input.focus(); input.select();
}
/* a click anywhere else saves, even on things that do not take the cursor */
addEventListener('pointerdown', e => { const input = $('#nav input.rename'); if (input && e.target !== input) input.blur(); }, true);

/* folder shortcuts open that folder's chat list; on the Chats and Commands screens the Spaces do too */
$('#nav').addEventListener('click', e => {
  const spaces = ['term', 'cmds', 'appr'].includes(S.view) ? ',[data-space]' : '';
  const b = e.target.closest('[data-open],[data-more],[data-web],[data-rename],[data-yes],[data-no],[data-goto],[data-project],[data-folder]' + spaces); if (!b) return;
  e.stopPropagation();
  const d = b.dataset;
  if (d.open) resume(d.open);
  else if (d.more) chatMenu(d.more, b);
  else if (d.web) goToTab(d.web);
  else if (d.rename !== undefined) startRename(b);
  else if (d.goto) App.show(d.goto);
  else if (d.project) openThing('P:' + P[d.project].name);
  else if (d.folder) openThing('d:' + d.folder);
  else if (d.space !== undefined) openThing('g:' + d.space);
  else { const [tab, request] = (d.yes || d.no).split('|'); App.answer(tab, request, d.yes ? 'allow' : 'deny'); }
});

applyDots(); sum(ROOT); applyLook(); render(); requestAnimationFrame(frame);
