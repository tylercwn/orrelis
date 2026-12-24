/* ---------- Approvals: your latest chats as large boxes. Click one to open it in the middle; click any other to go back. ----------
   The open chat is the same one the Chats tab shows, so everything in it works as usual. Boxes are placed by hand (left, top, width,
   height) so they can glide between the grid and the edge of the open chat. */
const Approvals = (() => {
  const term = $('#term'), layer = $('#apprBoxes'), bar = $('#apprBar'), foot = $('#apprFoot'), note = foot.querySelector('textarea');
  const FILTERS = [['recent', 'Recent'], ['needs', 'Needs you'], ['new', 'New'], ['busy', 'Working'], ['open', 'Open'], ['pinned', 'Pinned']];
  const HINT = { recent: 'No chats yet. Press New chat to start one.', needs: 'Nothing needs you right now.', new: 'No new messages.', busy: 'Claude is not working in any chat.', open: 'No chats are open in this window.', pinned: 'No pinned chats. Use the three dots beside a chat, then Pin chat.' };
  const PAD = 12, GAP = 10, TAIL = {}, els = new Map();
  let pick = Object.assign({ by: 'recent', project: '' }, store.get('approvalsView', {})), order = [], shown = false, openTab = null, made = null, before = null, asked = false, at = Date.now();
  if (!FILTERS.some(f => f[0] === pick.by)) pick.by = 'recent';

  /* ----- which chats, and in what order ----- */
  function items() {
    const waiting = App.asking(), open = App.all(), byId = new Map(open.filter(t => !t.fork && t.sid).map(t => [t.sid, t]));
    const one = (c, t) => ({ c, t, sid: c?.sid || t.sid, tab: t?.id, title: c?.t || t.title, asks: t ? waiting.filter(a => a.tab === t.id) : [],
      busy: c ? App.working(c.sid) : !!t.busy, time: Math.max(c ? at - c.d * 864e5 : 0, t?.lastAt || 0) });
    const unsaved = open.filter(t => t.kind === 'chat' && !C['c' + t.sid] && (t.proc || t.saved && !t.fork || t.asks.size)); /* not read from disk yet */
    return [...ALL.map(c => one(c, byId.get(c.sid))), ...unsaved.map(t => one(null, t))].sort((a, b) => b.time - a.time);
  }
  const fits = { recent: () => true, needs: i => i.asks.length || i.c && !i.busy && needsYou(i.c), new: i => i.c?.new, busy: i => i.busy, open: i => i.t, pinned: i => i.c && isPinned(i.c.id) };
  const same = (a, b) => a.sid === b.sid || a.tab && a.tab === b.tab; /* a copied chat changes its id but stays in its box */
  /* Boxes never move or vanish while you are looking, so a click cannot land on the wrong chat. Only coming back to the tab or changing the filter sorts them again. */
  function choose(all, again) {
    const inside = i => !pick.project || i.c && P[i.c.pid]?.name === pick.project;
    let want = all.filter(i => inside(i) && fits[pick.by](i)).slice(0, pick.by === 'recent' ? 10 : 30);
    if (pick.by === 'recent') { const missed = all.filter(i => i.asks.length && inside(i) && !want.includes(i)); if (missed.length) want = [...want.slice(0, Math.max(0, 10 - missed.length)), ...missed]; } /* an approval is never left out */
    if (again) return order = want;
    const next = order.map(o => all.find(i => same(i, o))).filter(Boolean), fresh = want.filter(i => !next.includes(i));
    for (const f of fresh) {
      const gone = pick.by === 'recent' && next.length >= 10 ? next.findLastIndex(i => !want.includes(i) && i.tab !== openTab) : -1;
      if (gone >= 0) next[gone] = f; else if (pick.by !== 'recent' || next.length < 10 || f.asks.length) next.push(f);
    }
    return order = next;
  }

  /* ----- what a box says ----- */
  const put = (el, html) => { if (el.was !== html) { el.was = html; el.innerHTML = html; } }; /* untouched when nothing changed, so a click is never lost */
  function words(i) {
    const said = i.t?.kind === 'chat' ? [...i.t.log.querySelectorAll(':scope>.msg.claude,:scope>.msg.you')] : [], last = said.at(-1);
    if (last) {
      const body = last.querySelector('.body'), you = last.matches('.you') ? null : said.findLast(m => m.matches('.you'));
      return { you: you?.querySelector('.body').textContent.trim().slice(0, 200) || '', mine: last.matches('.you'), html: body.innerHTML.length < 20000 ? body.innerHTML : esc(body.textContent.slice(0, 2000)) };
    }
    const d = TAIL[i.sid]; return d ? { you: d.by === 'you' ? '' : d.you, mine: d.by === 'you', html: d.html } : { you: '', html: '' };
  }
  function askHtml(i) {
    const a = i.asks[0]; if (!a) return i.c?.live === 'waiting' && !i.t?.proc ? '<p>Waiting for you in another window or iTerm. Answer it there.</p>' : '';
    const id = `data-req="${esc(a.request)}" data-chat="${esc(a.tab)}"`, more = i.asks.length > 1 ? `<span class="soft small">1 of ${i.asks.length}</span>` : '';
    if (!a.quick) return `<p>${esc(a.text)}</p><div class="row2"><button type="button" class="primary" data-open>Open to answer</button>${more}</div>`;
    return `<p>${esc(a.text.startsWith('Run:') ? 'Wants to run' : 'Wants to use ' + a.text.split(':')[0])}</p><pre tabindex="0">${esc(a.full)}</pre><div class="row2">${a.cut ? '<button type="button" class="primary" data-open>Open to read it all</button>' : `<button type="button" class="primary" ${id} data-v="allow">Allow</button>`}<button type="button" class="plain" ${id} data-v="deny">Deny</button>${more}</div>`;
  }
  function box(i) {
    const key = i.tab && els.get('t' + i.tab) ? 't' + i.tab : 's' + i.sid; let el = els.get(key);
    if (!el && i.tab && i.t.was) for (const s of i.t.was) if (els.has('s' + s)) el = els.get('s' + s);
    if (!el) {
      el = document.createElement('article'); el.className = 'abox';
      el.innerHTML = '<header><span class="adots"></span><button type="button" class="atitle"></button><i class="soft small"></i></header><div class="asub soft small clip"></div><div class="aask"></div><div class="amsg"><p class="ayou"></p><div class="asay"></div></div>';
      layer.append(el);
    }
    el.key = key; el.item = i; return el;
  }
  function fill(el, i) {
    const [head, sub, ask, msg] = el.children, w = words(i), t = i.t;
    put(head.children[0], i.c ? lamp(i.c) : i.busy ? '<i class="lamp busy"></i>' : '');
    put(head.children[1], esc(i.title)); head.children[1].title = i.title;
    put(head.children[2], i.time ? shortAgo(Math.max(0, (Date.now() - i.time) / 864e5)) : '');
    put(sub, esc([i.c ? P[i.c.pid].name : t.folder, i.busy ? (t?.status || 'Working') + '…' : i.c?.x ? 'folder moved or deleted' : t?.kind === 'term' ? 'terminal view' : i.c ? nice(i.c.m) : ''].filter(Boolean).join(', ')));
    const html = askHtml(i), id = i.asks[0]?.request || '';
    if (ask.was !== html) {
      put(ask, html); ask.hidden = !html;
      /* a request that has only just appeared cannot be answered by a click meant for the one before it */
      if (id && el.req !== id) { const b = [...ask.querySelectorAll('button')]; b.forEach(x => { x.disabled = true; }); setTimeout(() => b.forEach(x => { x.disabled = false; }), 450); }
      el.req = id;
    }
    el.classList.toggle('asks', !!i.asks.length);
    put(msg.children[0], w.you ? `<b>You</b> ${esc(w.you)}` : ''); msg.children[0].hidden = !w.you;
    put(msg.children[1], w.html ? (w.mine ? '<b class="soft">You</b> ' : '') + w.html : '<span class="soft">Loading…</span>');
  }

  /* ----- where everything goes ----- */
  function layout() {
    const t = openTab && App.tab(openTab), base = t ? t.el.querySelector('.cfoot') : foot;
    if (!shown) return;
    layer.style.bottom = base.offsetHeight + 'px'; layer.style.top = (t ? 0 : bar.offsetHeight) + 'px';
    const W = layer.clientWidth, H = layer.clientHeight, list = order.map(i => i.el).filter(Boolean); if (!W) return;
    const set = (el, x, y, w, h, kind) => { el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; el.dataset.kind = kind; el.inert = kind === 'gone'; };
    if (!t) {
      const cols = clamp(Math.floor((W - PAD) / 340), 1, 5), rows = Math.ceil(list.length / cols), w = (W - 2 * PAD - (cols - 1) * GAP) / cols, h = clamp((H - PAD - (rows - 1) * GAP) / rows, 270, 420);
      list.forEach((el, n) => set(el, PAD + n % cols * (w + GAP), Math.floor(n / cols) * (h + GAP), w, h, 'grid'));
      return;
    }
    const others = list.filter(el => el.item.tab !== openTab), wide = W >= 820 && H >= 380, asks = el => +!el.item.asks.length,
      near = [...others].sort((a, b) => asks(a) - asks(b)).slice(0, wide ? 9 : 2 * clamp(Math.floor(W / 150), 2, 4)).sort((a, b) => others.indexOf(a) - others.indexOf(b)), /* one that is waiting always has a place */ strip = 62, side = wide ? clamp(W * .14, 150, 210) : 0;
    const spots = { top: [], left: [], right: [], bottom: [] }, turn = wide ? ['top', 'left', 'right', 'bottom'] : ['top', 'bottom'];
    near.forEach((el, n) => spots[turn[n % turn.length]].push(el));
    const mt = spots.top.length ? PAD + strip + GAP : PAD, mb = spots.bottom.length ? strip + GAP : 0, ml = spots.left.length ? PAD + side + GAP : PAD, mr = spots.right.length ? PAD + side + GAP : PAD;
    const across = (row, y) => row.forEach((el, n) => { const w = (W - 2 * PAD - (row.length - 1) * GAP) / row.length; set(el, PAD + n * (w + GAP), y, w, strip, 'strip'); });
    const down = (col, x) => col.forEach((el, n) => { const h = (H - mt - mb - (col.length - 1) * GAP) / col.length; set(el, x, mt + n * (h + GAP), side, h, 'side'); });
    across(spots.top, PAD); across(spots.bottom, H - strip); down(spots.left, PAD); down(spots.right, W - PAD - side);
    for (const el of list) if (!near.includes(el)) set(el, ml, mt, W - ml - mr, H - mt - mb, 'gone'); /* the open chat's own box grows into place, then the chat covers it */
    for (const [k, v] of Object.entries({ mt, mb, ml, mr })) term.style.setProperty('--' + k, v + 'px');
  }

  function paintBar(all) {
    const n = all.filter(i => i.asks.length).length;
    put(bar, `<div class="seg" role="group" aria-label="Which chats to show">${FILTERS.map(([k, name]) => `<button type="button" data-by="${k}" aria-pressed="${pick.by === k}">${name}${k === 'needs' && n ? ` <b class="num">${n}</b>` : ''}</button>`).join('')}</div><select aria-label="Project"><option value="">All projects</option>${projects.map(p => p.name).sort((a, b) => a.localeCompare(b)).map(p => `<option ${p === pick.project ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`);
  }
  function paint(again) {
    if (!shown) return;
    if (openTab && (App.active() !== openTab || !App.tab(openTab))) { openTab = null; made = null; } /* it was closed, or another chat took its place */
    const t = openTab && App.tab(openTab), all = items();
    if (pick.project && !projects.some(p => p.name === pick.project)) pick.project = '';
    choose(all, again);
    const keep = new Set();
    for (const i of order) { const el = box(i); i.el = el; keep.add(el); fill(el, i); }
    for (const el of layer.querySelectorAll('.abox')) if (!keep.has(el)) el.remove();
    els.clear(); for (const i of order) { els.set('s' + i.sid, i.el); if (i.tab) els.set('t' + i.tab, i.el); }
    if (!t && document.activeElement !== bar.querySelector('select')) paintBar(all);
    const none = layer.querySelector('.none'); none.hidden = !!order.length; if (!order.length) none.textContent = pick.project ? `${HINT[pick.by].split('.')[0]} in ${pick.project}.` : HINT[pick.by];
    term.classList.toggle('open', !!t); bar.inert = !!t;
    layout(); ask();
  }
  /* the latest words of chats that are not open here are read from disk, only when they have changed */
  function ask() {
    if (asked) return;
    const sids = order.filter(i => i.c && TAIL[i.sid]?.n !== i.c.n && !(i.t?.kind === 'chat' && i.t.log.querySelector('.msg.claude,.msg.you'))).map(i => i.sid);
    if (!sids.length) return;
    asked = true; for (const s of sids) TAIL[s] = { ...TAIL[s], html: TAIL[s]?.html || '', n: C['c' + s].n };
    host({ op: 'tails', sids });
  }
  function tails(found) {
    asked = false;
    for (const [sid, d] of Object.entries(found)) TAIL[sid] = { ...TAIL[sid], ...d, html: d.text ? (d.by === 'you' ? esc(d.text) : ChatView.md(d.text)) : '<span class="soft">No messages to show.</span>' };
    paint();
  }

  /* ----- opening and going back ----- */
  const watch = new ResizeObserver(() => { if (shown) layout(); });
  watch.observe(term); watch.observe(foot);
  const marksOf = t => JSON.stringify([t.profile, t.model, t.effort, t.mode, t.ultracode]);
  function expand(i) {
    const had = App.all().map(t => t.id), was = App.active();
    if (i.t?.kind === 'term') { App.show(i.tab); return toast('This chat is in terminal view, so it opens in Chats.'); }
    const id = App.openHere(i.c?.id, i.tab); if (!id) return;
    const t = App.tab(id); openTab = id; before = was; made = had.includes(id) ? null : marksOf(t);
    watch.observe(t.el.querySelector('.cfoot'));
    const text = note.value.trim();
    if (text && !t.mirror) { t.box.value = t.box.value.trim() ? t.box.value + '\n' + text : text; note.value = ''; }
    i.tab = id; paint(); App.marks();
    t.box.dispatchEvent(new Event('input')); t.newest.jump();
    requestAnimationFrame(() => { if (openTab === id && !t.mirror) { t.box.focus(); t.box.setSelectionRange(t.box.value.length, t.box.value.length); } });
  }
  function back() {
    const t = App.tab(openTab), id = openTab; if (!id) return;
    App.look(); openTab = null;
    if (t) watch.unobserve(t.el.querySelector('.cfoot'));
    /* a chat you only looked at is put away again, so the Chats tab does not fill up */
    if (t && made && !t.proc && !t.busy && !t.asks.size && !t.box.value.trim() && !t.files.length && !t.ranHere?.length && marksOf(t) === made) { for (const i of order) if (i.tab === id) i.tab = undefined; App.drop(id, before); }
    made = null; paint();
  }
  layer.addEventListener('click', e => {
    const el = e.target.closest('.abox'); if (!el) return;
    const b = e.target.closest('button');
    if (b?.dataset.v) { App.answer(b.dataset.chat, b.dataset.req, b.dataset.v); return paint(); }
    if (e.target.closest('.aask pre')) return; /* reading or copying the command */
    if (openTab) return back();
    expand(el.item);
  });
  bar.addEventListener('click', e => { const b = e.target.closest('[data-by]'); if (b) { pick.by = b.dataset.by; filter(); } });
  bar.addEventListener('change', e => { pick.project = e.target.value; e.target.blur(); filter(); });
  function filter() { store.set('approvalsView', pick); layer.scrollTop = 0; paint(true); }
  note.addEventListener('input', () => { note.style.height = 'auto'; note.style.height = Math.min(note.scrollHeight, 180) + 'px'; });
  note.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (note.value.trim()) toast('Now click the chat it is for.'); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && shown && openTab && !e.defaultPrevented && !document.querySelector('dialog[open]') && $('#ctx').hidden && !e.target.matches?.('input,textarea')) back(); });
  setInterval(() => { if (shown && !document.hidden) paint(); }, 1000);

  return {
    paint, tails, back, tab: () => shown ? openTab : null,
    scanned() { at = Date.now(); },
    /* the tab itself: always the grid */
    home() { if (shown) return openTab ? back() : paint(true); openTab = null; setView('appr'); },
    view(on) { term.classList.toggle('appr', on); if (on && !shown) { shown = true; paint(true); } else if (on) paint(); else shown = false; },
  };
})();
