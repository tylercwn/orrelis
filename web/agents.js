/* ---------- Helper agents: a row of boxes above the message box, and a pop-up showing everything one did ---------- */
const Agents = (() => {
  const isAgent = name => ['Agent', 'Task', 'Workflow'].includes(name);
  const SAY = { running: 'Working', done: 'Finished', failed: 'Failed', stopped: 'Stopped' };
  let open = null, timer = 0; /* the pop-up: {tab, sid, h, pane, next, facts, back} */

  const helpers = t => t.helpers || (t.helpers = new Map());
  const about = h => [SAY[h.state], h.type, h.steps ? plural(h.steps, 'step') : ''].filter(Boolean).join(', ');
  const box = h => `<button type="button" class="agent ${h.state}" data-agent="${esc(h.key)}" title="${esc(`${h.desc}. ${about(h)}. Click to look inside.`)}"><i class="adot"></i><span class="clip"><b>${esc(h.desc)}</b><span class="soft small">${esc(h.state === 'running' && h.last ? h.last : about(h))}</span></span></button>`;

  /* the row above the message box: what is working now, and what finished since your last message */
  function paint(t) {
    const row = t.el.querySelector('.cfoot > .agents');
    if (row) {
      const html = [...helpers(t).values()].filter(h => h.state === 'running' || h.recent).map(box).join('');
      row.hidden = !html;
      if (row.shown !== html) { row.innerHTML = html; row.shown = html; }
    }
    t.log.querySelectorAll('.msg.helper').forEach(el => {
      const h = helpers(t).get(el.dataset.use), html = h && box(h);
      if (h && el.shown !== html) { el.querySelector('.body').innerHTML = html; el.shown = html; }
    });
  }
  function started(t, id, name, input) {
    const h = helpers(t).get(id) || { use: id, key: id, state: 'running', steps: 0, last: '', recent: !!t.moving }, team = name === 'Workflow';
    Object.assign(h, { desc: String(input.description || input.name || (team ? 'A team of agents' : 'Helper agent')).slice(0, 90), type: input.subagent_type || (team ? 'team' : ''), team });
    helpers(t).set(id, h);
    const el = ChatView.put(t, 'helper', team ? 'Claude started a team of agents' : 'Claude started an agent', '');
    el.dataset.use = id; paint(t);
    return el;
  }
  /* the step's result: a background agent only reports that it has started */
  function result(t, id, text, failed) {
    const h = helpers(t).get(id); if (!h) return false;
    const run = h.team && text.match(/\bwf_[\w-]{6,}/)?.[0]; if (run) h.key = run;
    if (failed) h.state = 'failed';
    else if (!/^\s*(Async agent launched|Workflow launched)/i.test(text)) h.state = 'done';
    paint(t); return true;
  }
  /* messages about agents that arrive while Claude works; true when the chat itself has nothing more to show */
  function live(t, m) {
    if (m.parent_tool_use_id) {
      const h = helpers(t).get(m.parent_tool_use_id);
      if (h && m.type === 'assistant') {
        for (const b of m.message?.content || []) if (b.type === 'tool_use') { h.steps++; h.last = `${b.name}: ${ChatView.brief(b.input)}`.slice(0, 160); }
        paint(t);
      }
      if (open?.h.key === m.parent_tool_use_id) soon(150);
      return true;
    }
    if (m.type !== 'system' || !/^task_/.test(m.subtype || '')) return false;
    const h = helpers(t).get(m.tool_use_id); if (!h) return true;
    if (m.task_id) h.task = m.task_id;
    if (m.subtype === 'task_progress') h.steps = Math.max(h.steps, m.usage?.tool_uses || 0);
    if (m.subtype === 'task_notification') h.state = m.status === 'completed' ? 'done' : m.status === 'failed' ? 'failed' : 'stopped';
    paint(t); return true;
  }
  /* what is on disk, for chats opened again or running somewhere else */
  const ask = t => { if (helpers(t).size && t.sid) host({ op: 'agents', tab: t.id, sid: t.sid }); };
  function listed(tab, data) {
    const t = App.tab(tab); if (!t) return;
    const alive = t.proc || !!C['c' + t.sid]?.live, all = data.agents || [];
    for (const h of helpers(t).values()) {
      const mine = all.filter(a => h.team ? a.run && a.run === h.key : a.use === h.use), going = mine.filter(a => a.state === 'running');
      if (!alive && h.state === 'running') h.state = mine.length && !going.length ? mine[0].state : 'stopped';
      else if (h.state === 'running' && mine.length && !going.length && !h.team) h.state = mine[0].state;
      if (going.length) { h.steps = Math.max(h.steps, going.reduce((n, a) => n + (a.steps || 0), 0)); h.last = going[0].last || h.last; }
    }
    paint(t);
    if (open?.h.team && open.tab === tab) drawTeam(all.filter(a => a.run === open.h.key));
  }
  const settled = t => { for (const h of helpers(t).values()) if (h.state === 'running') h.state = 'stopped'; paint(t); };
  const cleared = t => { for (const h of helpers(t).values()) if (h.state !== 'running') h.recent = false; paint(t); };

  /* stops one agent and leaves the chat and the others running */
  function stop(t, key) {
    const h = [...helpers(t).values()].find(x => x.key === key);
    if (!h?.task || h.state !== 'running' || !t.proc) return false;
    host({ op: 'stopAgent', tab: t.id, task: h.task }); return true;
  }
  /* the same row of boxes, for the phone */
  const summary = t => [...helpers(t).values()].filter(h => h.state === 'running' || h.recent).map(h => ({ key: h.key, desc: h.desc, state: h.state, type: h.type, steps: h.steps, last: h.last, stop: !!h.task && h.state === 'running' }));

  /* ----- the pop-up ----- */
  const dlg = $('#dlgAgent');
  function soon(ms) { clearTimeout(timer); timer = setTimeout(fetchMore, ms); }
  function fetchMore() {
    if (!open || !dlg.open) return;
    if (open.h.team) host({ op: 'agents', tab: open.tab, sid: open.sid });
    else host({ op: 'agent', sid: open.sid, key: open.h.key, from: open.next });
    if (!open.facts || open.facts.state === 'running') soon(1200);
  }
  function heading(f) {
    const secs = f.started && f.ended ? Math.max(0, (new Date(f.ended) - new Date(f.started)) / 1000) : 0;
    const took = !secs ? '' : secs < 90 ? plural(Math.round(secs), 'second') : plural(Math.round(secs / 60), 'minute');
    $('#agentTitle').textContent = f.desc || 'Agent';
    $('#agentStop').hidden = !(open?.h.task && f.state === 'running');
    $('#agentAbout').className = 'soft small ' + f.state;
    $('#agentAbout').innerHTML = `<i class="adot"></i>${esc([SAY[f.state], f.type, f.model && nice(f.model.split('/').pop()), f.steps && plural(f.steps, 'step'), took].filter(Boolean).join(', '))}`;
  }
  function show(t, h, back) {
    const pane = { side: true, id: 'agent', sid: t.sid, el: $('#agentBody'), youName: 'Instructions', helpers: new Map() };
    open = { tab: t.id, sid: t.sid, h, pane, next: 0, back, facts: null };
    ChatView.mountSide(pane); heading(h);
    $('#agentBack').hidden = !back;
    ChatView.note(pane, h.team ? 'Looking up the team…' : 'Reading what this agent has done…');
    if (!dlg.open) dlg.showModal();
    fetchMore();
  }
  function shown(key, data) {
    if (!open || open.h.key !== key || open.h.team) return;
    const { pane } = open;
    if (data.missing) { if (!open.next) { pane.log.innerHTML = ''; ChatView.note(pane, 'Nothing is recorded for this agent yet.'); } return; }
    if (open.next && data.from !== open.next) return; /* the answer to an earlier question */
    if (!open.next) { pane.log.innerHTML = ''; if (data.from) ChatView.note(pane, `${data.from.toLocaleString()} earlier messages are not shown.`); }
    pane.moving = open.next > 0;
    for (const r of data.items) ChatView.take(pane, r);
    for (const x of pane.helpers.values()) if (data.state !== 'running' && x.state === 'running') x.state = 'done';
    paint(pane);
    open.next = data.total; open.facts = data; heading(data);
    pane.log.classList.toggle('going', data.state === 'running');
  }
  function drawTeam(list) {
    open.facts = { state: !list.length || list.some(a => a.state === 'running') ? 'running' : 'done' };
    heading({ desc: open.h.desc, state: open.facts.state, type: plural(list.length, 'agent') });
    open.list = list;
    const html = [...new Set(list.map(a => a.phase))].map(p => `${p ? `<h3>${esc(p)}</h3>` : ''}<div class="agents">${list.filter(a => a.phase === p).map(a => box({ ...a, key: a.id })).join('')}</div>`).join('') || '<div class="msg note">The team has not started any agents yet.</div>';
    if (open.pane.shown !== html) { open.pane.log.innerHTML = html; open.pane.shown = html; }
  }
  addEventListener('click', e => {
    const b = e.target.closest?.('[data-agent]'); if (!b) return;
    const inside = open && dlg.contains(b), t = App.tab(inside ? open.tab : App.active()), key = b.dataset.agent; if (!t) return;
    const member = inside && open.list?.find(a => a.id === key); /* an agent's own agents, and a team's members, open the same way */
    const h = member ? { ...member, key } : [...helpers(inside ? open.pane : t).values()].find(x => x.key === key);
    if (h) show(t, h, inside ? { h: open.h, back: open.back } : null);
  });
  $('#agentBack').addEventListener('click', () => { const t = App.tab(open?.tab), b = open?.back; if (t && b) show(t, b.h, b.back); });
  $('#agentStop').addEventListener('click', () => { const t = App.tab(open?.tab); if (t && stop(t, open.h.key)) toast('Stopping this agent…'); });
  dlg.addEventListener('close', () => { clearTimeout(timer); open = null; });

  /* background agents, and another window's, are looked up while any is still going */
  setInterval(() => { const t = App.tab(App.active()); if (t?.kind === 'chat' && !document.hidden && [...helpers(t).values()].some(h => h.state === 'running')) ask(t); }, 4000);
  return { isAgent, started, result, live, ask, listed, shown, settled, cleared, paint, stop, summary };
})();
