/* ---------- The chat screen: you, Claude, commands, actions and approvals, each in its own colour ---------- */
const ChatView = (() => {
  const COLOURS = [['you', 'Your messages', '#8ccaff'], ['claude', 'Claude’s replies', '#eceaf5'], ['cmd', 'Commands', '#7ee2a8'], ['give', 'Commands to copy', '#ffd60a'], ['act', 'Other actions', '#c7a6ff'], ['out', 'Command results', '#9794ad'], ['ask', 'Needs your answer', '#ffc46b'], ['bg', 'Chat background', '#0b0b11']];
  const FONTS = { avenir: ['Avenir (app font)', '"Avenir Next",Avenir,-apple-system,sans-serif'], system: ['Mac system', '-apple-system,system-ui,sans-serif'], serif: ['Serif', 'Charter,Georgia,serif'], mono: ['Typewriter', '"SF Mono",Menlo,monospace'] };
  const SIZES = [['size', 'Text size', 12, 19, .5, 13.5, 'px'], ['line', 'Line spacing', 1.3, 2, .05, 1.55, ''], ['gap', 'Space between messages', 4, 28, 1, 12, 'px'], ['width', 'Chat width', 600, 1400, 20, 880, 'px']];
  const fresh = () => Object.assign(Object.fromEntries(COLOURS.map(([k, , v]) => [k, v])), Object.fromEntries(SIZES.map(s => [s[0], s[5]])), { font: 'system' });
  const svg = d => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = { pin: svg('<path d="M12 17v5M9 3h6l-1 6 4 4v2H6v-2l4-4z"/>'), term: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3M13 15h4"/>'), more: svg('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>') };
  const MODES = [['', 'Usual', 'Whatever your Claude Code settings say'], ['auto', 'Auto', 'Claude judges what is safe to run'], ['manual', 'Manual', 'Ask before every action'], ['acceptEdits', 'Accept edits', 'Edit files without asking, ask for the rest'], ['plan', 'Plan', 'Plan first and change nothing until you agree']];
  const EFFORTS = [['', 'Usual'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max']];
  const CLAUDE_MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['fable', 'Fable'], ['haiku', 'Haiku']].map(([value, displayName]) => ({ value, displayName }));
  const BUILTIN = [['compact', 'Shorten the conversation so far'], ['context', 'Show what is filling Claude’s memory'], ['cost', 'Show usage'], ['init', 'Write a project guide'], ['review', 'Review changes']];
  const BTW = ['btw', 'Ask a side question in a pop-up; it is not added to this chat'];
  /* once: the new look uses the Mac's own font, so chats move off the old default (change it back in Settings) */
  if (!store.get('macfont')) { const saved = store.get('chat', {}); if (saved.font === 'avenir') store.set('chat', { ...saved, font: 'system' }); store.set('macfont', true); }
  let look = Object.assign(fresh(), store.get('chat', {}));

  /* ----- how chats look ----- */
  function applyColours() {
    const root = document.documentElement.style;
    for (const [k] of COLOURS) root.setProperty('--c-' + k, look[k]);
    for (const [k, , , , , , unit] of SIZES) root.setProperty('--c-' + k, look[k] + unit);
    root.setProperty('--c-font', (FONTS[look.font] || FONTS.avenir)[1]);
  }
  function paintSettings() {
    $('#chatColours').innerHTML = COLOURS.map(([k, name]) => `<label class="swatch"><input type="color" data-colour="${k}" value="${esc(look[k])}"><span>${name}</span></label>`).join('');
    $('#chatSizes').innerHTML = `<label>Font<select data-look="font">${Object.entries(FONTS).map(([k, [n]]) => `<option value="${k}" ${k === look.font ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`
      + SIZES.map(([k, name, min, max, step]) => `<label>${name}<input type="range" data-look="${k}" min="${min}" max="${max}" step="${step}" value="${look[k]}"></label>`).join('');
  }
  const change = (k, v) => { look[k] = v; store.set('chat', look); applyColours(); };
  $('#chatColours').addEventListener('input', e => { if (e.target.dataset.colour) change(e.target.dataset.colour, e.target.value); });
  $('#chatSizes').addEventListener('input', e => { const k = e.target.dataset.look; if (k) change(k, k === 'font' ? e.target.value : +e.target.value); });
  $('#cReset').addEventListener('click', () => { look = fresh(); store.set('chat', look); applyColours(); paintSettings(); });
  applyColours(); paintSettings();

  /* a little formatting: code blocks, inline code, bold, headings and tables; everything is escaped first */
  const table = block => `<table>${block.trim().split('\n').filter(r => !/^\|[\s:|-]+\|$/.test(r.trim())).map((r, i) => `<tr>${r.trim().slice(1, -1).split('|').map(c => i ? `<td>${c.trim()}</td>` : `<th>${c.trim()}</th>`).join('')}</tr>`).join('')}</table>`;
  /* commands for you to run get their own colour and an underline; double-click copies one */
  const COMMAND = /^(\$ |! \S|\.\/\S|~\/bin\/\S|\/[a-z][\w:-]*(\s|$)|[A-Z_]+=\S* \S|(claude|ccr)(\s|$)|(sudo|bash|sh|zsh|cd|ls|cat|open|brew|npm|npx|pnpm|node|python3?|pip3?|uv|git|gh|ssh|scp|rsync|curl|wget|docker|tailscale|defaults|launchctl|killall|pkill|chmod|chown|mkdir|rm|cp|mv|ln|touch|tar|unzip|make|swift|swiftc|stripe|ollama|source|export|echo|which|security|osascript|softwareupdate) \S)/;
  const give = yes => yes ? ' class="give" title="Double-click to copy"' : '';
  const fence = part => {
    const lang = part.match(/^([\w+-]*)\n/)?.[1], body = part.replace(/^[\w+-]*\n/, ''), first = body.split('\n').map(l => l.trim()).find(l => l && l[0] !== '#') || '';
    return `<pre${give(lang ? /^(bash|sh|shell|zsh|console|terminal)$/i.test(lang) : COMMAND.test(first))}>${esc(body)}</pre>`;
  };
  const md = text => String(text).split(/```/).map((part, i) => i % 2 ? fence(part)
    : esc(part).replace(/\[([^\]\n]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g, '<a href="$2" title="$2">$1</a>').replace(/`([^`\n]+)`/g, (_, c) => `<code${give(COMMAND.test(c.trim()))}>${c}</code>`).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/^#{1,5} +(.+)$/gm, '<b>$1</b>').replace(/(?:^\|.*\|[ \t]*(?:\n|$))+/gm, table)).join('');
  const short = s => { s = String(s ?? ''); return s.length > 4000 ? s.slice(0, 4000) + '\n…' : s; };
  const flat = v => typeof v === 'string' ? v : Array.isArray(v) ? v.map(b => b.text || (b.type === 'image' ? '[picture]' : '')).join('\n') : '';
  const brief = i => String(i?.command ?? i?.file_path ?? i?.pattern ?? i?.url ?? i?.query ?? i?.description ?? i?.skill ?? Object.values(i || {}).find(v => typeof v === 'string') ?? '');
  const copyGive = el => {
    host({ op: 'copy', text: el.textContent.replace(/^\$ /gm, '').trim() });
    getSelection().removeAllRanges();
    el.classList.add('copied'); setTimeout(() => el.classList.remove('copied'), 900);
    toast('Command copied.');
  };
  addEventListener('dblclick', e => { const el = e.target.closest?.('.give'); if (el) copyGive(el); });
  /* one click copies a command too: the plus cursor promises it. Selecting text with the mouse is left alone. */
  addEventListener('click', e => { const el = e.target.closest?.('.give'); if (el && getSelection().isCollapsed) copyGive(el); });

  /* the newest message stays in view until you scroll up; back at the bottom, it follows again */
  function stick(log) {
    let on = true, last = 0;
    const down = () => { if (on) log.scrollTop = log.scrollHeight; };
    log.addEventListener('wheel', e => { if (e.deltaY < 0 && -e.deltaY > Math.abs(e.deltaX) && log.scrollTop > 0 && !e.target.closest('pre')) on = false; }, { passive: true });
    /* only your own scrolling stops it: the page also moves up by itself when a reply is redrawn shorter */
    let hand = 0; const touch = () => { hand = Date.now(); };
    for (const type of ['wheel', 'pointerdown', 'pointermove', 'keydown']) log.addEventListener(type, e => { if (type !== 'pointermove' || e.buttons) touch(); }, { passive: true });
    log.addEventListener('scroll', () => { const left = log.scrollHeight - log.scrollTop - log.clientHeight; if (left < 2 || (left < 40 && log.scrollTop > last)) on = true; else if (log.scrollTop < last && Date.now() - hand < 600) on = false; last = log.scrollTop; });
    log.addEventListener('click', e => { const s = e.target.closest('summary'); if (s && !s.parentElement.open) on = false; }, true);
    log.addEventListener('toggle', e => { if (e.target.matches('.step,.steps')) on = log.scrollHeight - log.scrollTop - log.clientHeight < 2; }, true); /* opening a step to read it: do not scroll away */
    const sizes = new ResizeObserver(() => { if (log.clientHeight) down(); else last = 0; }); sizes.observe(log); /* window, message box or tab changes, and messages that grow after they arrive, like pictures */
    new MutationObserver(list => { for (const m of list) if (m.target === log) for (const n of m.addedNodes) if (n.nodeType === 1) sizes.observe(n); down(); }).observe(log, { childList: true, subtree: true, characterData: true }); /* anything new */
    return { on: () => on, jump: () => { on = true; down(); } };
  }

  /* ----- putting things on screen ----- */
  /* several steps in a row share one line, which names the newest; a single step stays as it is */
  function titled(run) {
    const list = [...run.querySelectorAll(':scope>.step')], bad = list.filter(s => s.matches('.bad')).length;
    run.firstElementChild.innerHTML = `${list.length} steps${bad ? `, ${bad} did not work` : ''} <span class="soft">${list.at(-1).firstElementChild.innerHTML}</span>`;
  }
  function gather(t, el) {
    const prev = t.log.lastElementChild;
    if (!prev?.matches('.step,.steps')) return false;
    let run = prev;
    if (prev.matches('.step')) { run = document.createElement('details'); run.className = 'msg steps'; run.open = prev.open; run.innerHTML = '<summary class="who"></summary>'; prev.replaceWith(run); run.append(prev); }
    run.append(el); titled(run); return true;
  }
  function put(t, cls, who, html, before) {
    const step = /\bstep\b/.test(cls), el = document.createElement(step ? 'details' : 'div'), top = step ? 'summary' : 'div'; el.className = 'msg ' + cls; /* a step stays folded until you open it */
    el.innerHTML = (who ? `<${top} class="who">${who}</${top}>` : '') + `<div class="body">${html}</div>`;
    if (t.moving) el.classList.add('fresh');
    if (step && !before && gather(t, el)) return el;
    t.log.insertBefore(el, before || null);
    return el;
  }
  const note = (t, text) => put(t, 'note', '', esc(text));
  /* one line where the chat was compacted; the summary Claude carries on from is folded inside it */
  const compacted = (t, before, after) => put(t, 'note compacted', '', `<details><summary>Chat compacted${before && after ? `<span class="soft">: ${sizeName(before)} to ${sizeName(after)}</span>` : ''}</summary><div class="told"></div></details>`);
  const summary = (el, text) => { el.querySelector('.told').innerHTML = md(text); };
  const warn = (t, text) => put(t, 'warn', '', esc(text));
  /* Files travel as a short list of their locations at the end of a message, so saved chats can show them again. */
  const FILES = /(?:^|\n\n)\[Attached files\]\n((?:\/[^\n]+(?:\n|$))+)$/;
  const PICTURE = /\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp)$/i;
  const withFiles = (text, files) => files.length ? `${text}${text ? '\n\n' : ''}[Attached files]\n${files.join('\n')}` : text;
  const seen = new Map(); /* previews already fetched, by location */
  const fileTile = (path, extra = '') => `<span class="file" data-file="${esc(path)}" title="${esc(path)}"><button type="button" data-finder="${esc(path)}" aria-label="Show ${esc(tail(path))} in Finder"><i class="ficon">${esc((path.match(/\.(\w{1,4})$/)?.[1] || 'file').toUpperCase())}</i><span class="clip">${esc(tail(path))}</span></button>${extra}</span>`;
  function dress(tile, p) {
    if (!p.there) { tile.classList.add('gone'); tile.title = 'Moved or deleted: ' + tile.dataset.file; return; }
    if (p.folder) tile.querySelector('.ficon').textContent = 'Folder';
    if (p.src && !tile.querySelector('img')) { const img = new Image(); img.alt = ''; img.src = p.src; tile.classList.add('pic'); tile.querySelector('.ficon').replaceWith(img); }
  }
  const fetchTiles = el => el.querySelectorAll('[data-file]').forEach(x => { const p = seen.get(x.dataset.file); if (p) dress(x, p); else host({ op: 'preview', path: x.dataset.file }); });
  function preview(path, p) {
    if (p.there) { seen.set(path, p); if (seen.size > 60) seen.delete(seen.keys().next().value); }
    document.querySelectorAll('[data-file]').forEach(x => { if (x.dataset.file === path) dress(x, p); });
  }
  addEventListener('click', e => { const b = e.target.closest?.('[data-finder]'); if (b) host({ op: 'finder', path: b.dataset.finder }); });
  function you(t, text) {
    const files = (text.match(FILES)?.[1] || '').split('\n').filter(Boolean), words = files.length ? text.replace(FILES, '') : text;
    const el = put(t, 'you', t.youName || 'You', md(words) + (files.length ? `<div class="files">${files.map(f => fileTile(f)).join('')}</div>` : ''));
    if (files.length) fetchTiles(el);
    el.said = text.trim(); return el;
  }
  /* messages Claude has not taken yet, oldest first; the first can be sent now */
  function waits(t) {
    t.log.querySelectorAll('.waitline').forEach(e => e.remove());
    const mine = [...t.log.querySelectorAll(':scope>.you')].reverse(), used = new Set();
    for (const [i, w] of (t.waits || []).map((w, i) => [i, w]).reverse()) {
      const el = mine.find(e => !used.has(e) && e.said === w.text.trim()); if (!el) continue; used.add(el);
      el.insertAdjacentHTML('beforeend', `<div class="waitline"><span>Waiting for Claude to finish</span>${i ? '' : '<button type="button" class="plain" data-now title="Stops what Claude is doing and starts on this">Send now</button>'}</div>`);
      el.querySelector('[data-now]')?.addEventListener('click', e => { e.target.disabled = true; App.sendNow(t); });
    }
  }
  const same = (t, text) => [...t.log.querySelectorAll(':scope>.you')].filter(e => e.said === text.trim()).length;
  function action(t, id, name, input) {
    if (name === 'AskUserQuestion') return t.uses.set(id, put(t, 'act', 'Claude asked you', (input.questions || []).map(q => esc(q.question)).join('<br>')));
    if (Agents.isAgent(name)) return t.uses.set(id, Agents.started(t, id, name, input));
    const bash = name === 'Bash';
    const el = put(t, bash ? 'shellcmd step' : 'act step', `${bash ? 'Command' : esc(name.replace(/^mcp__/, '').replace(/__/g, ' · '))} <span class="soft">${esc(String((bash && input.description) || brief(input)).slice(0, 200))}</span>`,
      bash ? `<code class="run">$ ${esc(short(input.command))}</code>` : esc(short(brief(input))));
    t.uses.set(id, el);
  }
  function result(t, id, content, failed) {
    const el = t.uses.get(id), text = short(flat(content)).trim(); if (!el) return;
    el.classList.add('over');
    if (Agents.result(t, id, text, failed) && !failed) return; /* what it found is inside its own box */
    if (!text) return;
    const step = el.matches('.step'); if (failed && step) { el.classList.add('bad'); if (el.parentElement?.matches('.steps')) titled(el.parentElement); }
    el.insertAdjacentHTML('beforeend', `<details class="out${failed ? ' bad' : ''}"${step ? ' open' : ''}><summary>${failed ? 'Did not work' : 'Result'}</summary><pre>${esc(text)}</pre></details>`);
  }
  /* one saved or incoming message from either side */
  function take(t, r) {
    const c = r.message?.content ?? r.content, blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : c || [];
    if (r.type === 'assistant') {
      for (const b of blocks) {
        if (b.type === 'text' && b.text.trim()) { t.said = true; if (t.stream) { clearTimeout(t.drawing); t.drawing = 0; t.stream.classList.remove('typing'); t.stream.querySelector('.body').innerHTML = md(b.text); t.stream = null; share(t, '', t.status); } else put(t, 'claude', 'Claude', md(b.text)); }
        else if (b.type === 'tool_use') action(t, b.id, b.name, b.input || {});
      }
      return;
    }
    if (r.isCompactSummary || r.isSynthetic && t.shrunk) { /* live, it comes looking like a message from you */
      summary(t.shrunk || compacted(t, ...(r.sizes || [])), flat(blocks)); t.shrunk = null; return;
    }
    const listed = blocks.some(b => b.type === 'text' && FILES.test(b.text)); /* the pictures are drawn from their files */
    for (const b of blocks) {
      if (b.type === 'tool_result') { result(t, b.tool_use_id, b.content, b.is_error); continue; }
      if (r.isMeta) continue;
      if (b.type === 'image') { if (!listed) you(t, '[picture]'); continue; }
      if (b.type !== 'text') continue;
      const s = b.text.trim(), tag = name => s.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1];
      if (tag('command-name') !== undefined) { const el = you(t, `${tag('command-name')} ${tag('command-args') || ''}`.trim()), up = el.previousElementSibling; if (/^\/compact\b/.test(el.said) && up?.matches('.compacted')) up.before(el); } /* saved chats list the command after its result */
      else if (tag('bash-input') !== undefined) { put(t, 'shellcmd', 'You ran', `<code class="run">! ${esc(tag('bash-input'))}</code>`); const out = `${tag('bash-stdout') || ''}${tag('bash-stderr') || ''}`.trim(); if (out) t.log.lastElementChild.insertAdjacentHTML('beforeend', `<details class="out"><summary>Result</summary><pre>${esc(short(out))}</pre></details>`); }
      else if (/^\s*Compacted\b/.test(tag('local-command-stdout') || '')) continue; /* the folded line says so already */
      else if (tag('local-command-stdout') !== undefined) put(t, 'claude', '', md(tag('local-command-stdout')));
      else if (s.startsWith('[Request interrupted')) note(t, 'Stopped.');
      else if (s && !r.isSynthetic && !s.startsWith('<') && !s.startsWith('Caveat:')) you(t, s);
    }
  }
  function load(t, data) {
    const back = t.newest.on() ? null : t.log.scrollHeight - t.log.scrollTop; /* reading back: stay on the same messages */
    const opened = [...t.uses].filter(([, el]) => el.matches('.step[open]')).map(([id]) => id), runs = [...t.uses].filter(([, el]) => el.parentElement?.matches('.steps[open]')).map(([id]) => id);
    const ran = (t.ranHere || []).map(r => t.log.querySelector(`[data-shell="${r.n}"]`)).filter(Boolean); /* commands you ran here that Claude has not been told about yet */
    const typing = t.mirror && t.stream, raw = t.raw; /* a reply still being written in the other window stays on screen */
    t.log.innerHTML = ''; t.uses.clear(); t.stream = null; t.raw = '';
    if (data.earlier) t.log.insertAdjacentHTML('beforeend', `<div class="msg note"><button class="plain" data-tool="earlier">Show ${data.earlier.toLocaleString()} earlier messages</button></div>`);
    if (data.used) App.filled(t, data.used);
    for (const r of data.items) take(t, r);
    for (const id of opened) t.uses.get(id)?.setAttribute('open', '');
    for (const id of runs) t.uses.get(id)?.closest('.steps')?.setAttribute('open', '');
    if (!data.items.length) note(t, 'No messages yet.');
    t.log.append(...ran);
    t.sent = (t.sent || []).filter(s => same(t, s.text) <= s.before && Date.now() - s.at < 600000); for (const s of t.sent) you(t, s.text); /* passed to the other window, not in the saved chat yet */
    if (typing && ![...t.log.querySelectorAll('.msg.claude .body')].pop()?.textContent.startsWith(typing.querySelector('.body').textContent)) { t.log.append(typing); t.stream = typing; t.raw = raw; }
    waits(t); Agents.ask(t);
    if (back === null) t.newest.jump(); else t.log.scrollTop = t.log.scrollHeight - back;
  }

  /* ----- questions Claude needs you to answer ----- */
  function ask(t, id, req) {
    const name = req.tool_name, input = req.input || {}, why = Explain.of(req, t.cwd);
    let body, buttons = [['allow', 'Allow', 'primary'], ...(req.permission_suggestions?.length ? [['always', 'Allow and don’t ask again', 'plain']] : []), ['deny', 'Deny', 'plain']];
    if (name === 'AskUserQuestion') {
      body = (input.questions || []).map((q, i) => `<fieldset data-q="${i}"><legend>${esc(q.question)}</legend>${q.options.map(o => `<label class="opt"><input type="${q.multiSelect ? 'checkbox' : 'radio'}" name="${id}-${i}" value="${esc(o.label)}"><span><b>${esc(o.label)}</b><span class="soft small">${esc(o.description || '')}</span></span></label>`).join('')}<input class="field" data-other placeholder="Or type your own answer"></fieldset>`).join('');
      buttons = [['answer', 'Send answer', 'primary'], ['deny', 'Skip', 'plain']];
    } else if (name === 'ExitPlanMode') {
      body = `<p><b>Claude has a plan and is waiting for your go-ahead.</b></p><div class="plan">${md(input.plan || '')}</div>`;
      buttons = [['allow', 'Approve the plan', 'primary'], ['deny', 'Keep planning', 'plain']];
    } else {
      const diff = input.old_string !== undefined ? `<pre class="minus">${esc(input.old_string)}</pre><pre class="plus">${esc(input.new_string)}</pre>` : input.content !== undefined ? `<pre>${esc(input.content)}</pre>` : ''; /* never shortened: you see all of what you allow */
      body = `<p><b>Claude wants to ${name === 'Bash' ? 'run a command' : 'use ' + esc(req.display_name || name)}.</b> </p>${Explain.html(why)}<pre class="what">${esc(brief(input))}</pre>${diff}`;
    }
    const el = put(t, 'ask', '<i class="bang">!</i> Needs your answer', `${body}<div class="row2">${buttons.map(([v, label, cls]) => `<button class="${cls}" data-answer="${v}">${label}</button>`).join('')}</div>`);
    t.asks.set(id, { el, req, why });
    el.querySelector('.row2').addEventListener('click', e => { const v = e.target.closest('[data-answer]')?.dataset.answer; if (v) decide(t, id, v); });
    el.scrollIntoView({ block: 'nearest' });
  }
  /* what a waiting question looks like in the sidebar */
  const whole = req => { const i = req.input || {}; return req.tool_name === 'ExitPlanMode' ? String(i.plan || '') : req.tool_name === 'Bash' ? String(i.command || '') : i.old_string !== undefined ? `${i.file_path || ''}\n\nTake out:\n${i.old_string}\n\nPut in:\n${i.new_string}` : i.content !== undefined ? `${i.file_path || ''}\n\nWrite:\n${i.content}` : JSON.stringify(i, null, 1); };
  const waiting = t => [...t.asks].map(([request, { req, why }]) => ({ tab: t.id, request, sid: t.sid, title: t.title, full: whole(req), ...(why ? { why } : {}),
    ...(req.tool_name === 'AskUserQuestion' ? { questions: req.input?.questions || [] } : req.tool_name === 'ExitPlanMode' ? { plan: true } : {}),
    quick: !['AskUserQuestion', 'ExitPlanMode'].includes(req.tool_name),
    text: req.tool_name === 'AskUserQuestion' ? 'Claude has a question' : req.tool_name === 'ExitPlanMode' ? 'A plan is waiting' : `${req.tool_name === 'Bash' ? 'Run' : req.display_name || req.tool_name}: ${brief(req.input).slice(0, 120)}` }));
  function decide(t, id, v, from = 'Mac', given = null) {
    const a = t.asks.get(id); if (!a) return;
    const w = waiting(t).find(x => x.request === id);
    const { el, req } = a, name = req.tool_name, input = req.input || {};
    let reply = { behavior: 'deny', message: name === 'ExitPlanMode' ? 'Keep planning; do not start yet.' : 'The user said no.' }, said = name === 'ExitPlanMode' ? 'Kept planning' : 'Denied';
    if (v === 'allow' || v === 'always') { reply = { behavior: 'allow', updatedInput: input, ...(v === 'always' ? { updatedPermissions: req.permission_suggestions } : {}) }; said = 'Allowed'; }
    if (v === 'answer') {
      const answers = {};
      for (const [i, q] of input.questions.entries()) {
        if (given) { const said = String(given[q.question] || '').trim(); if (!said) return; answers[q.question] = said; continue; } /* answered on the phone */
        const box = el.querySelector(`[data-q="${i}"]`), other = box.querySelector('[data-other]').value.trim(), picked = [...box.querySelectorAll('input:checked')].map(x => x.value);
        if (other) picked.push(other);
        if (!picked.length) return toast('Choose or type an answer first.');
        answers[q.question] = picked.join(', ');
      }
      reply = { behavior: 'allow', updatedInput: { ...input, answers } }; said = 'You answered: ' + Object.values(answers).join('; ');
    }
    host({ op: 'answer', tab: t.id, request: id, reply });
    host({ op: 'approved', title: t.title, text: `${w.text.split(':')[0]}: ${w.full}`, verdict: { allow: 'Allowed', always: 'Always allowed', deny: 'Denied', answer: 'Answered' }[v] || v, from });
    answered(t, id, said, v !== 'deny');
  }
  /* a denied request keeps a way back: ask Claude to try again, or run the command yourself */
  function answered(t, id, said, allowed) {
    const a = t.asks.get(id); if (!a) return; t.asks.delete(id);
    const cmd = a.req.tool_name === 'Bash' ? String(a.req.input?.command || '') : '';
    const fix = allowed ? '' : ` <button class="plain" data-retry>Try again</button>${cmd ? '<button class="plain" data-run>Run it here</button>' : ''}`;
    a.el.className = 'msg note'; a.el.innerHTML = `<div class="body">${esc(said)}${a.req.tool_name === 'AskUserQuestion' ? '' : ': ' + esc(brief(a.req.input).slice(0, 80))}${fix}</div>`;
    a.el.querySelector('[data-retry]')?.addEventListener('click', () => App.submit(t, 'Please try that again.', () => {}));
    if (cmd) a.el.querySelector('[data-run]')?.addEventListener('click', () => App.submit(t, '!' + cmd, () => {}));
    App.marks();
  }

  /* ----- what arrives while Claude is working ----- */
  const type = t => { if (t.stream) t.stream.querySelector('.body').innerHTML = md(t.raw); };
  /* another window showing this chat reads the reply as it is written */
  function share(t, text, status, done) {
    if (t.side || !t.sid || t.mirror) return;
    clearTimeout(t.sharing);
    const send = () => { t.shared = Date.now(); host({ op: 'live', sid: t.sid, text, status: status || '', done: !!done }); };
    if (done || Date.now() - (t.shared || 0) > 300) send(); else t.sharing = setTimeout(send, 300);
  }
  /* the other side of that: a read-only copy draws the reply being written elsewhere */
  function peeked(t, d) {
    status(t, d.status || ''); t.el.querySelector('[data-stop]').hidden = !d.status && !t.busy;
    if (d.text) { if (!t.stream) { t.stream = put(t, 'claude typing', 'Claude', ''); t.raw = ''; } if (t.raw !== d.text) { t.raw = d.text; type(t); } }
    else if (t.stream) { t.stream = null; t.raw = ''; host({ op: 'history', tab: t.id, sid: t.sid, limit: t.limit }); } /* finished: it stays until the saved chat, which has it now, takes its place */
    /* a yes-or-no request there can be answered here too */
    const a = d.asks?.[0];
    if (t.asked && (t.asked.id !== a?.request || !t.asked.el.isConnected)) { t.asked.el.remove(); t.asked = null; }
    if (a && !t.asked) {
      const can = a.quick, el = put(t, 'ask', '<i class="bang">!</i> Needs your answer', `<p><b>${esc(a.quick ? 'Claude wants to ' + (/^Run:/.test(a.text) ? 'run a command.' : `use ${a.text.split(':')[0]}.`) : a.text + '.')}</b></p>${Explain.html(a.why)}${a.quick ? `<pre class="what">${esc(a.full)}</pre>` : ''}${can ? '<div class="row2"><button class="primary" data-there="allow">Allow</button><button class="plain" data-there="deny">Deny</button></div>' : '<p class="soft">Answer it in the window running this chat.</p>'}`);
      t.asked = { id: a.request, el };
      el.addEventListener('click', e => { const v = e.target.closest('[data-there]')?.dataset.there; if (!v) return; el.querySelectorAll('button').forEach(b => { b.disabled = true; }); host({ op: 'decide', tab: a.tab, request: a.request, v }); });
    }
  }
  /* what Claude is doing this second, with how long this turn has taken */
  function status(t, text) {
    const fresh = t.status !== text; t.status = text;
    if (fresh) t.settling ||= setTimeout(() => { t.settling = 0; t.shown = t.status; tell(t); }, 300);
    if (fresh && t.busy) share(t, t.stream ? t.raw : '', text);
  }
  /* the words sit in their own line above the message box, never in the chat, and only change once something has lasted 0.3 seconds: the chat never moves for them */
  function tell(t) {
    const el = t.el.querySelector('.working'); if (!el) return;
    el.classList.toggle('on', !!t.shown); if (!t.shown) return; /* the old words fade out with it */
    const secs = t.lastSent && !t.mirror ? Math.round((Date.now() - t.lastSent) / 1000) : 0;
    const html = `<span>${esc(t.shown)}…<i aria-hidden="true">${secs < 3 ? '' : secs < 60 ? ` ${secs}s` : ` ${Math.floor(secs / 60)}m ${secs % 60}s`}</i></span>`; if (el.was !== html) { el.was = html; el.innerHTML = html; }
  }
  setInterval(() => { const t = App.tab(App.active()); if (t?.busy && t.kind === 'chat') tell(t); }, 1000);
  const tokens = u => u ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0) : 0;
  function live(t, m) {
    if (Agents.live(t, m)) return; /* helpers Claude starts have their own boxes */
    if (m.type === 'assistant' && !t.side && tokens(m.message?.usage)) App.filled(t, tokens(m.message.usage));
    /* the model Claude Code actually started with, for the button in the corner */
    if (m.type === 'system' && m.subtype === 'init' && m.model) { t.seen = m.model; paint(t); return; }
    if (m.type === 'stream_event') {
      const ev = m.event || {};
      if (ev.type === 'content_block_start') {
        const kind = ev.content_block?.type, tool = ev.content_block?.name;
        if (kind === 'text') { t.stream = put(t, 'claude typing', 'Claude', ''); t.raw = ''; }
        status(t, kind === 'text' ? 'Writing' : /thinking/.test(kind) ? 'Thinking' : tool === 'Bash' ? 'Preparing a command' : tool ? 'Preparing ' + tool.replace(/^mcp__/, '').replace(/__/g, ' ') : 'Working');
      }
      else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && t.stream) {
        t.raw += ev.delta.text;
        t.drawing ||= setTimeout(() => { t.drawing = 0; type(t); share(t, t.raw, t.status); }, 50); /* a timer, so it keeps going when the window is covered */
      }
    } else if (m.type === 'assistant' || m.type === 'user') { if (!m.isReplay) take(t, m); }
    else if (m.type === 'control_request') {
      if (m.request?.subtype !== 'can_use_tool') host({ op: 'refuse', tab: t.id, request: m.request_id });
      else if (t.side) host({ op: 'answer', tab: t.id, request: m.request_id, reply: { behavior: 'deny', message: 'This is a side question: answer without using tools.' } });
      else ask(t, m.request_id, m.request);
    }
    else if (m.type === 'control_cancel_request') answered(t, m.request_id, 'No longer needed');
    else if (m.type === 'control_response') {
      const r = m.response?.response;
      if (r?.commands?.length) store.set('commands', r.commands.map(c => [c.name, String(c.description || '').slice(0, 90)]));
      if (r?.models?.length && !t.side) { t.models = r.models; paint(t); }
      if (r?.rate_limits) App.limits(r.rate_limits);
      if (r?.maxTokens && !t.side) App.filled(t, tokens(r.apiUsage) || t.saved && r.totalTokens, r.isAutoCompactEnabled && r.autoCompactThreshold || r.maxTokens);
      if (r?.session && !t.side) t.total = r.session.total_cost_usd || 0;
    }
    else if (m.type === 'system' && m.subtype === 'compact_boundary') { t.shrunk = compacted(t, m.compact_metadata?.pre_tokens, m.compact_metadata?.post_tokens); App.filled(t, m.compact_metadata?.post_tokens); }
    else if (m.type === 'system' && m.subtype === 'status') { if (m.status === 'compacting') status(t, 'Compacting the chat'); else if (m.compact_result) status(t, 'Working'); }
    else if (m.type === 'result') {
      if (!t.side) host({ op: 'tune', tab: t.id, context: true });
      if (!t.said && typeof m.result === 'string' && m.result) put(t, 'claude', '', md(m.result));
      else if (m.is_error && !/interrupt|aborted/i.test(m.subtype + m.result)) { note(t, 'Claude stopped with a problem: ' + short(m.result || m.subtype)); App.providerDown(t, m.result || m.subtype); }
      t.stream?.classList.remove('typing'); clearTimeout(t.drawing); t.drawing = 0; t.stream = null; t.said = false; share(t, '', '', true);
      /* the usual reasons a model on this Mac cannot answer, in plain words */
      if (m.is_error && kindOf(setupOf(t.profile)) === 'local') {
        const why = String(m.result), app = setupOf(t.profile).name;
        const say = /does not support tools/i.test(why) ? 'This model can’t use tools, and Claude Code needs them. Pick another model below.' : /not found|may not exist/i.test(why) ? `${app} does not have this model. Pick another one below.`
          : /connect|refused|fetch failed/i.test(why) ? `${app} stopped answering. Check it is still open, then send your message again.` : /context|too long|exceed/i.test(why) ? `The chat is longer than this model has room for. Raise its context length in ${app}, or switch to a bigger model.` : '';
        if (say) note(t, say);
      }
      /* signed out: offer the way back in right here */
      if (m.is_error && setupOf(t.profile)?.family === 'claude' && /\/login|not logged in|authentication_error|OAuth (session|token)|invalid authentication/i.test(String(m.result))) put(t, 'note', '', 'Claude has signed you out. <button class="primary" data-tool="signin">Sign in again</button>');
    }
  }

  /* ----- the controls above the message box ----- */
  const nameOf = model => model ? nice(String(model).split('/').pop()) : '';
  const whereRuns = m => m.cloud ? 'Runs on Ollama’s computers, not this Mac' : m.memory && m.memory < 25000 ? `Only ${memory(m.memory)} memory set, too little for Claude Code` : 'Runs on this Mac';
  /* [heading, [[value, name, detail]]] for whatever setup the chat is using */
  function choices(t) {
    const router = routerSetup(setupOf(t.profile));
    if (kindOf(setupOf(t.profile)) === 'local') return [[`In ${setupOf(t.profile).name}`, (localApp(setupOf(t.profile))?.models || []).map(m => [m.id, nameOf(m.id), whereRuns(m)])]];
    if (!router) return [['', (t.models || App.claudeModels() || CLAUDE_MODELS).filter(m => m.value !== 'default').map(m => [m.value, m.displayName, m.description || ''])]];
    const slots = [['opus', 'Opus slot'], ['sonnet', 'Sonnet slot'], ['haiku', 'Haiku slot'], ['fable', 'Fable slot']].filter(([k]) => router.models[k]).map(([k, n]) => [k, n, nameOf(router.models[k])]);
    return [['This setup', slots], ...ROUTER.providers.map(p => [`Any model on ${p.name}`, p.models.map(m => [`${p.name}/${m}`, nameOf(m), ''])])];
  }
  const modelName = (t, value) => { const hit = choices(t).flatMap(g => g[1]).find(m => m[0] === value); return hit ? (hit[1].endsWith('slot') ? hit[2] : hit[1]) : nameOf(value); };
  /* the button's short form: the model's first word, then its number ("Deep.. 4.1") */
  const shortModel = text => {
    const words = String(text || '').replace(/^Claude\s+/i, '').trim().split(/\s+/).filter(Boolean);
    const head = (words[0] || '').replace(/[-\d].*$/, '') || words[0] || '';
    return [head.length > 6 ? head.slice(0, 5) + '..' : head, ...words.flatMap(w => w.match(/\d+(?:[.-]\d+)*/g) || [])].join(' ').trim() || words.join(' ');
  };
  /* ----- how big a chat gets before Claude Code compacts it. It takes 100K to 1M and quietly ignores anything else ----- */
  const SMALL = 100000, BIG = 1000000, sizeName = n => !n ? 'Usual' : n >= BIG ? +(n / BIG).toFixed(1) + 'M' : n < 1000 ? 'under 1K' : Math.round(n / 1000) + 'K';
  const readSize = text => { const m = String(text).trim().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*([km]?)$/i); if (!m) return NaN; const n = +m[1], u = m[2].toLowerCase(); return Math.round(u === 'm' ? n * BIG : u === 'k' || n <= 1000 ? n * 1000 : n); };
  const sizeBox = (n, extra = '') => `<div class="effort csize"><b class="ename">${n ? `Compacts near ${sizeName(n)}` : 'Usual'}</b><div class="csrow"><input type="range" data-size min="100" max="1000" step="25" value="${(n || 400000) / 1000}" aria-label="Compact size, in thousands of tokens"><input class="field" data-sizetext value="${n ? sizeName(n) : ''}" placeholder="Usual" aria-label="Compact size, for example 250K"></div><div class="ticks soft small"><span>100K</span><span>1M</span></div>
    <p class="soft small">When a chat reaches this size, Claude sums up the older part and carries on. Smaller uses less of your allowance, but Claude forgets details sooner.${n ? '' : ' Usual leaves it to your Claude Code settings.'}</p><div class="csrow"><button type="button" class="plain" data-usualsize ${n ? '' : 'disabled'}>Use usual</button>${extra}</div></div>`;
  /* the slider and the box follow each other; pick gets 0 for usual */
  function sizing(root, pick) {
    root.addEventListener('input', e => { if (!e.target.matches('[data-size]')) return; const n = e.target.value * 1000; root.querySelector('[data-sizetext]').value = sizeName(n); root.querySelector('.csize .ename').textContent = `Compacts near ${sizeName(n)}`; });
    root.addEventListener('change', e => {
      if (e.target.matches('[data-size]')) return pick(e.target.value * 1000);
      if (!e.target.matches('[data-sizetext]')) return;
      const text = e.target.value.trim(), n = readSize(text); if (!text || /^usual$/i.test(text)) return pick(0);
      if (n >= SMALL && n <= BIG) return pick(n);
      root.querySelector('.csize .ename').textContent = 'Pick a size from 100K to 1M'; e.target.select(); /* a toast would be behind Settings */
    });
    root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-sizetext]')) { e.preventDefault(); e.target.blur(); } }); /* Return would close Settings */
    root.addEventListener('click', e => { if (e.target.closest('[data-usualsize]')) pick(0); });
  }
  const compactBox = t => { const room = localApp(setupOf(t.profile))?.models.find((m, i) => t.model ? m.id === t.model : !i)?.memory; return sizeBox(t.compact, `<button type="button" class="plain" data-compactnow ${t.saved && !t.busy ? '' : 'disabled'}>Compact now</button>`) + (room && room <= SMALL ? `<p class="soft small csnote">This model has ${sizeName(room)} of memory, so its chats compact before that whatever you pick.</p>` : ''); };
  const effortName = value => (EFFORTS.find(e => e[0] === (value || '')) || EFFORTS[0])[1];
  /* the setup's short name and the model really in use for a chat (the setup's own model when nothing is picked) */
  const chipOf = t => {
    const label = (setupOf(t.profile)?.name || '').replace(/ \(.*\)/, '').replace(/\s+(subscription|plan|your usual|usual)$/i, '').trim() || 'Model';
    const model = t.model ? modelName(t, t.model)
      : routerSetup(setupOf(t.profile))?.models.default ? nameOf(routerSetup(setupOf(t.profile)).models.default)
      : kindOf(setupOf(t.profile)) === 'local' ? nameOf(localApp(setupOf(t.profile))?.models[0]?.id || '')
      : [t.seen, t.sid && C['c' + t.sid]?.m].filter(m => m && (kindOf(setupOf(t.profile)) !== 'claude' || family(m) === 'claude')).map(nice)[0] || ''; /* a chat that has moved to your plan does not name the model it had before */
    return { label, model, short: !model ? '' : kindOf(setupOf(t.profile)) === 'local' ? model : shortModel(model) }; /* local names need their size (30b), so they are not shortened */
  };
  function paint(t) {
    const q = s => t.el.querySelector(s); if (t.side || !q('.cbar')) return;
    const claude = setupOf(t.profile)?.family === 'claude';
    t.el.querySelectorAll('[data-perm]').forEach(b => b.setAttribute('aria-pressed', b.dataset.perm === (t.mode || '')));
    const pinned = isPinned('c' + t.sid), pin = q('[data-tool=pinside]'); pin.setAttribute('aria-pressed', pinned); pin.title = pinned ? 'Unpin from the sidebar' : 'Pin to the sidebar';
    const { label, model, short } = chipOf(t);
    const chip = q('[data-menu=model]');
    chip.textContent = (model ? `${label} : ${short}` : label) + ' ▾';
    chip.title = model ? `${label} · ${model}` : label;
    q('[data-menu=compact]').textContent = `Compact: ${sizeName(t.compact)} ▾`;
    q('[data-menu=effort]').textContent = `Effort: ${effortName(t.effort)}${t.ultracode && claude ? ' + Ultracode' : ''} ▾`;
    t.paintBlind?.();
    q('.cost').textContent = App.costText(t);
    q('.usage').innerHTML = App.usageHtml(t);
  }
  /* ----- the model pop-up: your setups, what each Claude name runs, then everything else by maker, with prices ----- */
  const MAKERS = [[/claude/, 'Anthropic'], [/gpt|^o\d/, 'OpenAI'], [/gemini|gemma/, 'Google'], [/deepseek/, 'DeepSeek'], [/glm/, 'Z.ai'], [/qwen/, 'Alibaba · Qwen'], [/minimax/, 'MiniMax'], [/kimi/, 'Moonshot'], [/llama/, 'Meta'], [/mistral|mixtral/, 'Mistral'], [/grok/, 'xAI'], [/nemotron/, 'NVIDIA']];
  const makerOf = id => MAKERS.find(([r]) => r.test(id.split('/').pop()))?.[1] || 'Other';
  const fullName = id => (makerOf(id) === 'Anthropic' ? 'Claude ' : '') + nice(id.split('/').pop().replace(/(\d)-(\d)(?=$|-)/, '$1.$2')).replace(/^Claude /, '').replace(/-(?=\d)/g, ' ');
  const priceOf = id => { const parts = id.split('/'); return parts[0].startsWith('openrouter') ? window.CC_PRICES?.models[parts.slice(1).join('/').replace(/-1017$/, '')] : null; };
  const perStep = p => { const s = window.CC_PRICES.step; return (s.in * p.in + s.out * p.out + s.cacheRead * (p.cache ?? p.in) + s.cacheWrite * p.in) / 1e6; };
  const dollars = v => '$' + (v === 0 ? '0' : v < .1 ? v.toFixed(3) : v.toFixed(2));
  const stepText = p => { const v = perStep(p); return v < .001 ? '<$0.001' : '≈' + dollars(v); };
  const memory = n => !n ? '' : n >= 1e6 ? Math.round(n / 1e5) / 10 + 'M' : Math.round(n / 1000) + 'K';
  const tag = provider => provider === 'openrouter' ? '' : provider === 'openrouter-private' ? 'private' : provider;
  /* can the model behind a chat see pictures? true, false, or null when nobody has published an answer */
  const plainName = id => id.split('/').pop().replace(/\./g, '-').replace(/-\d{4}$/, '');
  function sees(id) {
    if (!id) return null;
    const exact = priceOf(id); if (exact?.see !== undefined) return exact.see;
    const twin = Object.entries(window.CC_PRICES?.models || {}).find(([k, m]) => m.see !== undefined && plainName(k) === plainName(id));
    return twin ? twin[1].see : null;
  }
  function modelId(t) { if (kindOf(setupOf(t.profile)) === 'local') return t.model || localApp(setupOf(t.profile))?.models[0]?.id || ''; const r = routerSetup(setupOf(t.profile)); return !r ? '' : t.model?.includes('/') ? t.model : r.models[t.model || 'default'] || ''; }
  const canSee = t => setupOf(t.profile)?.family === 'claude' ? true : sees(modelId(t));
  /* models that can, from the same provider so a private setup stays private: dearest, middle and cheapest */
  function seers(t) {
    const from = modelId(t).split('/')[0], known = new Map();
    for (const id of ROUTER.providers.filter(p => p.name === from).flatMap(p => p.models.map(m => `${p.name}/${m}`))) if (sees(id) && !known.has(fullName(id))) known.set(fullName(id), id);
    const cost = id => priceOf(id) ? perStep(priceOf(id)) : 0, list = [...known.values()].sort((a, b) => cost(b) - cost(a));
    return [...new Set([list[0], list[list.length >> 1], list.at(-1)])].filter(Boolean).map(id => ({ id, name: fullName(id), price: priceOf(id) ? stepText(priceOf(id)) + ' a step' : '' }));
  }
  const PLAN_USE = { opus: 'Uses more of your plan', sonnet: 'Middle use of your plan', haiku: 'Lightest on your plan', fable: 'Uses the most of your plan' };
  let order = 'maker';
  const localTrouble = p => { const a = localApp(p); return !a?.running ? `${p.name} is not running. Open it and its models appear here.` : a.locked ? `${p.name} asks for a key. Switch off Require Authentication in its server settings.` : `${p.name} has no models yet. Download one there.`; };
  function slotCards(t, router) {
    const kind = kindOf(setupOf(t.profile));
    if (kind === 'local') return choices(t)[0][1].map(([id, name, where]) => `<button type="button" class="slot" data-model="${esc(id)}" aria-pressed="${t.model === id}"><i>${esc(where)}</i><b>${esc(name)}</b><span>${esc(id)}</span></button>`).join('') || `<p class="soft small" style="grid-column:1/-1;margin:0 8px 6px">${esc(localTrouble(setupOf(t.profile)))}</p>`;
    if (!router) return (t.models || App.claudeModels() || CLAUDE_MODELS).filter(m => m.value !== 'default').map(m => {
      const family = Object.keys(PLAN_USE).find(k => (m.value + ' ' + m.displayName).toLowerCase().includes(k));
      return `<button type="button" class="slot" data-model="${esc(m.value)}" aria-pressed="${t.model === m.value}"><i>${kind === 'claude' ? 'In your plan' : 'This setup'}</i><b>${esc(m.displayName)}</b><span>${kind === 'claude' ? PLAN_USE[family] || '' : ''}</span></button>`;
    }).join('');
    return ['opus', 'sonnet', 'haiku', 'fable'].filter(k => router.models[k]).map(k => {
      const id = router.models[k], p = priceOf(id), via = tag(id.split('/')[0]);
      return `<button type="button" class="slot" data-model="${k}" aria-pressed="${t.model === k}"><i>When Claude asks for ${k[0].toUpperCase() + k.slice(1)}</i><b>${esc(fullName(id))}</b><span>${p ? `${stepText(p)} a step · ${memory(p.ctx)} memory` : `${esc(via)} · price not published`}</span></button>`;
    }).join('');
  }
  function modelRows(t) {
    const all = ROUTER.providers.flatMap(p => p.models.map(m => { const value = `${p.name}/${m}`; return { value, provider: p.name, maker: makerOf(value), name: fullName(value), price: priceOf(value) }; }));
    const row = m => `<button type="button" class="mrow" data-model="${esc(m.value)}" data-find="${esc(`${m.name} ${m.maker} ${m.provider}`.toLowerCase())}" aria-pressed="${t.model === m.value}"><span class="mn"><b>${esc(m.name)}</b>${tag(m.provider) ? `<em>${esc(tag(m.provider))}</em>` : ''}</span><span>${memory(m.price?.ctx)}</span><span>${m.price ? `${dollars(m.price.in)} · ${dollars(m.price.out)}` : 'not listed'}</span><span>${m.price ? stepText(m.price) : '–'}</span></button>`;
    const cost = m => m.price ? perStep(m.price) : 1e9;
    const heads = '<div class="colh"><span>Model</span><span>Memory</span><span>Per 1M in · out</span><span>A step</span></div>';
    const group = (title, list, note) => `<section><h3>${esc(title)}${note ? `<em>${note}</em>` : ''}</h3>${list.map(row).join('')}</section>`;
    if (order === 'price') return heads + group('All models, cheapest first', [...all].sort((a, b) => cost(a) - cost(b)));
    const makers = [...new Set(all.map(m => m.maker))].sort();
    return heads + makers.map(k => group(k, all.filter(m => m.maker === k).sort((a, b) => cost(b) - cost(a)))).join('');
  }
  function sheet(t) {
    const router = routerSetup(setupOf(t.profile)), kind = kindOf(setupOf(t.profile));
    return `<div class="mhead"><div class="pills" role="group" aria-label="Setup">${PROFILES.map(p => `<button type="button" data-setup="${esc(p.id)}" aria-pressed="${p.id === t.profile}">${esc(p.name)}</button>`).join('')}<button type="button" data-setup="__add" title="Add a setup">＋</button></div>
${router ? `<div class="mfind"><input type="search" placeholder="Find a model or company" aria-label="Find a model or company"><div class="seg" role="group" aria-label="Order"><button type="button" data-order="maker" aria-pressed="${order === 'maker'}">By company</button><button type="button" data-order="price" aria-pressed="${order === 'price'}">Cheapest</button></div></div>` : ''}${t.saved ? '<p class="mswitch">Switching model or provider makes the new one <b>re-read this whole chat</b>, so your next message is slower and uses more. In a long chat, press <b>Compact now</b> first.</p>' : ''}</div>
<div class="mbody"><button type="button" class="usual" data-model="" aria-pressed="${!t.model}"><b>Usual</b><span class="soft small">whatever this setup normally uses</span></button>
<h3>${kind === 'claude' ? 'Claude, on your plan' : kind === 'local' ? `Models in ${esc(setupOf(t.profile).name)}` : 'This setup'}</h3><div class="slots">${slotCards(t, router)}</div>${router ? `<div class="mlist">${modelRows(t)}</div>` : ''}</div>
<div class="mfoot">${router ? `Prices: OpenRouter’s public list, ${esc(window.CC_PRICES?.date || '')}, US$. “A step” is one request at your own average size. Providers that publish no prices show none.` : kind === 'local' ? 'Models that run on this Mac are free, and your messages are not sent to a provider. Give each one at least 64K of memory (context length) in its app.' : kind === 'other' ? 'This setup decides which model answers and what it costs.' : 'No extra charge: these count against your plan’s weekly and 5-hour limits.'}</div>`;
  }
  function menu(t, which) {
    const pop = t.el.querySelector('.pop');
    if (!which || (!pop.hidden && pop.dataset.which === which)) { pop.hidden = true; return; }
    pop.dataset.which = which; pop.hidden = false;
    pop.classList.toggle('sheet', which === 'model');
    if (which === 'model') { pop.innerHTML = sheet(t); if (PROFILES.some(p => p.server)) host({ op: 'local' }); return; }
    if (which === 'compact') { pop.innerHTML = compactBox(t); return; }
    const claude = setupOf(t.profile)?.family === 'claude';
    pop.innerHTML = `<div class="effort"><b class="ename">${effortName(t.effort)}</b><input type="range" data-effort min="0" max="${EFFORTS.length - 1}" step="1" value="${Math.max(0, EFFORTS.findIndex(e => e[0] === (t.effort || '')))}" aria-label="Effort"><div class="ticks soft small">${EFFORTS.map(e => `<span>${e[1]}</span>`).join('')}</div>${claude ? `<label class="opt"><input type="checkbox" data-ultra ${t.ultracode ? 'checked' : ''}><span><b>Ultracode</b><span class="soft small">Claude may run teams of helpers on big tasks. Uses much more of your allowance.</span></span></label>` : ''}</div>`;
  }
  addEventListener('pointerdown', e => { if (!e.target.closest?.('.pop,[data-menu]')) document.querySelectorAll('.pop').forEach(p => p.hidden = true); }, true);

  /* ----- the window for one chat ----- */
  const setupOptions = t => profileOptions(t.profile) + '<option value="__add">＋ Add setup…</option>';
  function mount(t) {
    t.uses = new Map(); t.asks = new Map();
    t.el.className = 'chatpane';
    t.el.innerHTML = `<div class="chead"><button class="icon backb" data-tool="back" title="Back to all the boxes" aria-label="Back to all the boxes">‹</button><div class="grow"><b class="clip ctitle"></b><span class="clip soft small cfolder"></span></div>
<button class="icon" data-tool="pinside" aria-label="Pin">${ICON.pin}</button><button class="icon" data-tool="iterm" title="Open in iTerm" aria-label="Open in iTerm">${ICON.term}</button><button class="icon" data-hmenu title="More" aria-label="More">${ICON.more}</button></div>
<div class="hmenu" hidden><button data-tool="pin">Add to desktop</button><button data-tool="ran">Commands</button><button data-tool="switch">Terminal view</button><button data-tool="fork">Fork chat</button><button data-tool="close">Close chat</button><button data-tool="colours">Settings</button></div>
<div class="clog" tabindex="0"></div>
<div class="cfoot"><div class="working" role="status"></div><div class="agents" aria-label="Agents" hidden></div><div class="slash" hidden></div><div class="pop" hidden></div>
<div class="composer"><div class="cbar"><div class="seg" role="group" aria-label="How much Claude asks first">${MODES.map(([v, n, help]) => `<button type="button" data-perm="${v}" title="${help}">${n}</button>`).join('')}</div><div class="usage"></div></div>
<div class="files" hidden></div><div class="blind small" role="status" hidden></div><div class="bhint soft small" hidden></div><textarea rows="1" placeholder="Message Claude.  / for commands, ! to run something yourself"></textarea>
<div class="sendrow"><button type="button" class="chipbtn" data-menu="model"></button><button type="button" class="chipbtn" data-menu="effort"></button><button type="button" class="chipbtn" data-menu="compact" title="How big the chat gets before it is compacted"></button><span class="grow"></span><span class="cost soft small num"></span><button class="plain" data-stop hidden>Stop</button><button class="primary send" data-send aria-label="Send" title="Send">↑</button></div></div></div>`;
    t.log = t.el.querySelector('.clog'); t.box = t.el.querySelector('textarea'); t.newest = stick(t.log); t.files = [];
    const tray = t.el.querySelector('.composer .files');
    const paintTray = () => { tray.hidden = !t.files.length; tray.innerHTML = t.files.map(f => fileTile(f, `<button type="button" class="unfile" data-drop="${esc(f)}" aria-label="Remove ${esc(tail(f))}">×</button>`)).join(''); fetchTiles(tray); t.paintBlind(); };
    const blind = t.el.querySelector('.blind'), pictures = () => t.files.filter(f => PICTURE.test(f));
    t.paintBlind = () => {
      const can = pictures().length ? canSee(t) : true, name = can === true ? '' : fullName(modelId(t) || 'This model'); blind.hidden = can === true; if (can === true) return;
      const list = seers(t);
      blind.innerHTML = `<span>${can === false ? `<b>${esc(name)}</b> can’t see pictures.` : `It is not known whether <b>${esc(name)}</b> can see pictures.`} ${list.length ? 'These in the same setup can:' : 'Nothing else from this provider can. Your Claude plan can: change setup with the button below.'}</span>${list.map(m => `<button type="button" class="plain" data-see="${esc(m.id)}">${esc(m.name)}${m.price ? ` <i class="soft">${esc(m.price)}</i>` : ''}</button>`).join('')}`;
    };
    blind.addEventListener('click', e => { const b = e.target.closest('[data-see]'); if (b) { App.tune(t, { model: b.dataset.see }); t.box.focus(); } });
    t.addFiles = list => { t.files = [...new Set([...t.files, ...list])].slice(0, 20); paintTray(); t.box.focus(); };
    tray.addEventListener('click', e => { const b = e.target.closest('[data-drop]'); if (b) { t.files = t.files.filter(f => f !== b.dataset.drop); paintTray(); t.box.focus(); } });
    /* a copied file or screenshot: the Mac side looks at the clipboard, because a page is never told where a file is */
    t.box.addEventListener('paste', e => { if (![...(e.clipboardData?.types || [])].includes('Files')) return; e.preventDefault(); host({ op: 'pasted' }); });
    /* clicking the chat puts the cursor in the box, unless you were selecting or copying something */
    t.log.addEventListener('click', e => { if (e.target.closest('a,button,pre,.give')) return; if (getSelection().isCollapsed) t.box.focus(); });
    t.el.querySelector('.ctitle').textContent = t.title; t.el.querySelector('.cfolder').textContent = t.folder;
    const list = t.el.querySelector('.slash'), hint = t.el.querySelector('.bhint'); let pick = 0, found = [];
    const show = () => { list.hidden = !found.length; list.innerHTML = found.map(([n, d], i) => `<button type="button" data-cmdname="${esc(n)}" aria-selected="${i === pick}"><b>/${esc(n)}</b><span class="soft small clip">${esc(d)}</span></button>`).join(''); list.children[pick]?.scrollIntoView({ block: 'nearest' }); };
    const choose = n => { t.box.value = `/${n} `; found = []; show(); t.box.focus(); };
    /* measuring needs the box small for a moment; the space it sits in is held still meanwhile, or the chat above would jump with every key */
    const grow = () => { const foot = t.el.querySelector('.cfoot'); foot.style.height = foot.offsetHeight + 'px'; t.box.style.height = 'auto'; const h = Math.min(t.box.scrollHeight, 180); t.box.style.height = h + 'px'; foot.style.height = ''; };
    /* what you type is kept as you type, so nothing is lost when the app closes */
    let keepT; const keep = () => { clearTimeout(keepT); const all = store.get('drafts', {}); if (t.box.value.trim()) all[t.sid] = t.box.value; else delete all[t.sid]; store.set('drafts', all); };
    addEventListener('pagehide', keep);
    const clear = () => { t.box.value = ''; grow(); hint.hidden = true; t.box.classList.remove('bangmode'); keep(); };
    const go = () => {
      const text = t.box.value.trim(); if (!text && !t.files.length) return;
      if (/^\/btw(\s|$)/i.test(text)) { clear(); return App.side(t, text.slice(4).trim()); }
      if (text.startsWith('!')) return App.submit(t, text, clear);
      const files = t.files;
      const shots = pictures(), can = canSee(t), send = () => App.submit(t, withFiles(text, files), () => { clear(); t.files = []; paintTray(); }, shots, canSee(t) === true);
      if (!shots.length || can !== false) return send();
      const best = seers(t).slice(0, 2);
      App.ask(`${fullName(modelId(t))} can’t see pictures`, 'Switch to a model that can, or send it anyway: it will only be told the name of the picture and where it is.', [...best.map(m => [`Use ${m.name}${m.price ? ` (${m.price})` : ''}`, () => { App.tune(t, { model: m.id }); send(); }]), ['Send anyway', send]]);
    };
    t.box.addEventListener('input', () => {
      grow(); const v = t.box.value, m = v.match(/^\/([\w:-]*)$/), all = [BTW, ...store.get('commands', BUILTIN).filter(c => c[0] !== 'btw')];
      found = m ? all.filter(([n]) => n.toLowerCase().includes(m[1].toLowerCase())).sort((a, b) => b[0].startsWith(m[1]) - a[0].startsWith(m[1])).slice(0, 40) : []; pick = 0; show();
      t.box.classList.toggle('bangmode', v.startsWith('!')); hint.hidden = !v.startsWith('!'); hint.textContent = 'This runs on your Mac in this chat’s folder. Claude sees the result with your next message.';
      clearTimeout(keepT); keepT = setTimeout(keep, 250);
    });
    t.box.addEventListener('keydown', e => {
      e.stopPropagation();
      /* Enter approves what this chat is waiting for, before it sends anything */
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !found.length && t.asks.size) {
        const [id, { req }] = [...t.asks].pop();
        if (!['AskUserQuestion', 'ExitPlanMode'].includes(req.tool_name)) { e.preventDefault(); return decide(t, id, 'allow'); }
      }
      if (found.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); pick = (pick + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; return show(); }
      if (found.length && (e.key === 'Tab' || (e.key === 'Enter' && found[pick][0] !== t.box.value.slice(1)))) { e.preventDefault(); return choose(found[pick][0]); }
      if (e.key === 'Escape') { if (found.length) { found = []; return show(); } if (t.busy) App.interrupt(t); }
      const send = prefs().send === 'mod' ? e.metaKey : !e.shiftKey;
      if (e.key === 'Enter' && send && !e.isComposing) { e.preventDefault(); found = []; show(); go(); }
    });
    list.addEventListener('click', e => { const b = e.target.closest('[data-cmdname]'); if (b) choose(b.dataset.cmdname); });
    t.el.querySelector('[data-send]').addEventListener('click', go);
    t.el.querySelector('[data-stop]').addEventListener('click', () => App.interrupt(t));
    const hmenu = t.el.querySelector('.hmenu');
    t.el.querySelector('[data-hmenu]').addEventListener('click', () => { hmenu.hidden = !hmenu.hidden; });
    t.el.addEventListener('click', e => { if (!e.target.closest('[data-hmenu]')) hmenu.hidden = true; });
    const foot = t.el.querySelector('.cfoot'), pop = t.el.querySelector('.pop');
    foot.addEventListener('click', e => {
      const b = e.target.closest('[data-perm],[data-menu],[data-model],[data-setup],[data-order]'); if (!b) return;
      if (b.dataset.menu) return menu(t, b.dataset.menu);
      if (b.dataset.setup === '__add') { pop.hidden = true; return Settings.addSetup(); }
      if (b.dataset.setup || b.dataset.order) { if (b.dataset.order) order = b.dataset.order; else if (b.dataset.setup !== t.profile) App.setSetup(t, b.dataset.setup); paint(t); pop.innerHTML = sheet(t); return; }
      if (b.dataset.perm !== undefined) App.setMode(t, b.dataset.perm);
      else { pop.hidden = true; App.tune(t, { model: b.dataset.model }); }
      paint(t);
    });
    pop.addEventListener('input', e => {
      if (!e.target.matches('.mfind input')) return;
      const find = e.target.value.trim().toLowerCase();
      pop.querySelectorAll('.mrow').forEach(r => { r.hidden = !r.dataset.find.includes(find); });
      pop.querySelectorAll('.mlist section').forEach(s => { s.hidden = !s.querySelector('.mrow:not([hidden])'); });
    });
    sizing(pop, n => { App.tune(t, { compact: n }); if (pop.dataset.which === 'compact') pop.innerHTML = compactBox(t); });
    pop.addEventListener('click', e => { if (!e.target.closest('[data-compactnow]')) return; pop.hidden = true; App.submit(t, '/compact', () => {}); });
    pop.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') pop.hidden = true; });
    pop.addEventListener('input', e => { if (e.target.matches('[data-effort]')) pop.querySelector('.ename').textContent = EFFORTS[e.target.value][1]; });
    pop.addEventListener('change', e => {
      if (e.target.matches('[data-effort]')) App.tune(t, { effort: EFFORTS[e.target.value][0] });
      if (e.target.matches('[data-ultra]')) App.tune(t, { ultracode: e.target.checked });
      paint(t);
    });
    paint(t);
  }
  /* the little window for a side question */
  function mountSide(t) { t.uses = new Map(); t.asks = new Map(); t.el.innerHTML = '<div class="clog" tabindex="0"></div><div class="working" role="status"></div>'; t.log = t.el.firstChild; t.newest = stick(t.log); }
  function busy(t, on) {
    if (on) { t.lastSent = Date.now(); t.said = false; } else if (t.busy) share(t, '', '', true);
    t.busy = on; const stop = t.el.querySelector('[data-stop]'); if (stop) stop.hidden = !on;
    status(t, on ? 'Working' : '');
  }
  /* what the message box says when the chat is also running somewhere else */
  function where(t, place) {
    t.box.placeholder = place === 'window' ? 'Message Claude. This chat is open in another window too' : place ? 'This chat is running in iTerm or another app' : 'Message Claude.  / for commands, ! to run something yourself';
  }
  const repaintSetups = t => { const s = t.el.querySelector('[data-set=profile]'); if (s) s.innerHTML = setupOptions(t); };

  /* for the phone page: the commands typed with "/", and what a model costs */
  const commands = () => store.get('commands', BUILTIN).filter(c => c[0] !== 'btw');
  const priceText = id => priceOf(id) ? stepText(priceOf(id)) + ' a step' : '';
  return { sizeBox, sizeName, sizing, md, isPicture: f => PICTURE.test(f), withFiles, canSee, brief, peeked, commands, priceText, preview, mount, mountSide, load, take, you, note, warn, put, busy, paint, choices, recheck() { document.querySelectorAll('.pop.sheet').forEach(p => { if (p.hidden || p.dataset.which !== 'model' || p.contains(document.activeElement) && document.activeElement.matches('input')) return; const t = App.all().find(x => x.el?.contains(p)); if (t && kindOf(setupOf(t.profile)) === 'local') p.innerHTML = sheet(t); }); }, chipOf, effortName, repaintSetups, waiting, answer: decide, paintSettings, live(t, m) { t.moving = true; live(t, m); t.moving = false; }, same, waits, where, MODES, EFFORTS };
})();
