const DATA = window.CC_DATA||[];
/* every way of starting Claude carries your choice about the output style reminder */
const host = m => window.webkit?.messageHandlers?.cc?.postMessage(['chat', 'open', 'iterm'].includes(m.op) ? { ...m, styleNote: prefs().styleNote, styleText: prefs().styleText } : m);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ABOUT = {}; /* a line about each project, shown under its name: add your own */
const FAMILY = {claude:{n:'Claude subscription',c:'#a584ff',v:'var(--claude)'},router:{n:'OpenRouter',c:'#4f9dff',v:'var(--router)'},local:{n:'Local model',c:'#45d0bd',v:'var(--local)'}};
const SETUPS = window.CC_PROFILES||[]; /* your setups, from profiles.json */
const PROFILES = SETUPS.filter(p=>!p.hidden);
const ROUTER = Object.assign({setups:[],providers:[],local:[]}, window.CC_ROUTER); /* what your router offers: names only */
const setupOf = id => SETUPS.find(p=>p.id===id);
const routerName = p => p?.command.match(/^ccr ([\w.-]+) /)?.[1] || '';
const routerSetup = p => ROUTER.setups.find(s=>s.name===routerName(p));
/* 'claude' your plan, 'router' through CCR, 'local' a model app on this Mac, 'other' a command that decides for itself */
const kindOf = p => p?.family==='claude' ? 'claude' : p?.server ? 'local' : routerName(p) ? 'router' : 'other';
const localApp = p => ROUTER.local.find(s=>s.id===p?.server);
const storeOf = p => p?.store ?? (p?.sharesChats===false ? p.id : ''); /* '' means it uses the shared chat folder */
const prefs = () => Object.assign({send:'enter',btwSave:true,usage:true,cost:true,balance:false,termSize:13,autoUpdate:true,browser:'',links:'app',openChats:false,onFail:'ask',styleNote:'once',styleText:''}, store.get('prefs',{}));
const family = m => m.startsWith('claude') ? 'claude' : store.get('localModels',[]).includes(m) ? 'local' : 'router';
const nice = m => { if(!m) return 'Unknown'; let s = m.split('/').pop().replace(/-\d{8}$/,'').replace(/^claude-/,'');
  if(m.startsWith('claude')) return s.replace(/-(\d+)-(\d+)$/,' $1.$2').replace(/-(\d+)$/,' $1').replace(/^./,c=>c.toUpperCase());
  return s.replace(/-1017$/,'').split(/[-:@]/).map(w=>w.replace(/^./,c=>c.toUpperCase())).join(' ').replace('Deepseek','DeepSeek').replace(/\bGlm\b/,'GLM').replace(/\bGpt\b/,'GPT').replace(/Qwen(\d)/,'Qwen $1'); };
const ago = d => d<.05?'Just now':d<1?Math.max(1,Math.round(d*24))+'h ago':d<1.5?'Yesterday':d<30?Math.round(d)+' days ago':d<45?'1 month ago':Math.round(d/30)+' months ago';
const heat = d => d<1?1:d<7?.78:d<30?.5:.24;
/* every dot in the app: [name, what it means, its colour, group]. Only colours you change are saved. */
const DOT_LIST = [['new', 'New message waiting', '#a584ff', 'Chats'], ['work', 'Claude is working', '#ffffff', 'Chats'], ['chrome', 'Claude Chrome extension', '#ff9f0a', 'Chats'], ['play', 'Playwright', '#ff453a', 'Chats'], ['ask', 'Needs your answer', '#eab063', 'Chats'],
  ['arun', 'Working', '#a584ff', 'Agents'], ['adone', 'Finished', '#7ee2a8', 'Agents'], ['afail', 'Failed', '#ff7a8c', 'Agents'], ['astop', 'Stopped', '#a5a2b8', 'Agents'],
  ['claude', 'Claude models', '#a584ff', 'Graph and New chat window'], ['router', 'OpenRouter models', '#4f9dff', 'Graph and New chat window'], ['local', 'Local models', '#45d0bd', 'Graph and New chat window'],
  ['tson', 'Connected', '#30d158', 'Tailscale'], ['tsstuck', 'On but not connected', '#ff453a', 'Tailscale'], ['tsoff', 'Off', '#6e6e78', 'Tailscale']];
const isWorking = c => { try { return App.working(c.sid); } catch (e) { return c.live === 'busy'; } };
/* one place beside a chat: small, white and glowing while Claude works, then purple once a new message is waiting */
const lamp = c => [c].flat().some(isWorking) ? '<i class="lamp busy" role="img" aria-label="Claude is working" title="Claude is working"></i>' : [c].flat().some(x => x.new) ? '<i class="lamp new" style="--c:var(--d-new,#a584ff);--o:1" role="img" aria-label="New message" title="New message"></i>' : '';
const brief = (t,p) => { const s=t.toLowerCase().startsWith(p.toLowerCase())?t.slice(p.length).replace(/^[\s\-:]+/,''):t; return s.length>3?s:t; };
const plural = (n,w) => `${n} ${w}${n===1?'':'s'}`;

/* renamed, moved or relinked since this window last looked: carry over everything it had arranged for the old folder, before any of it is read */
const FOLDERS = Object.assign({moves:[],added:[]}, window.CC_FOLDERS);
const lateMoves = FOLDERS.moves.slice((window.CC_STATE||{}).foldersSeen||0);
for(const m of lateMoves) Rehome.all([window.CC_STATE], m);
const projects = DATA.map((p,i) => ({id:'p'+i,name:p.p,group:p.g,about:ABOUT[p.p]||'',chats:p.chats.map(c=>({...c,id:'c'+c.k,pid:'p'+i}))}));
const summarise = p => { p.chats.sort((a,b)=>a.d-b.d); p.d=p.chats[0].d; p.folders=[...new Set(p.chats.map(c=>c.f))]; p.home=(p.chats.find(c=>!c.x)||p.chats[0]).f;
  const t={}; p.chats.forEach(c=>t[c.m]=(t[c.m]||0)+1); p.model=nice(Object.entries(t).sort((a,b)=>b[1]-a[1])[0][0]); };
projects.forEach(summarise);
const GROUPS = [...new Set(DATA.map(p=>p.g))];
const P = Object.fromEntries(projects.map(p=>[p.id,p]));
const C = Object.fromEntries(projects.flatMap(p=>p.chats).map(c=>[c.id,c]));

/* everything you arrange is saved by the app in state.json */
const STATE = window.CC_STATE||{};
const store = { get:(k,d)=>STATE[k]??d, set(k,v){ STATE[k]=v; host({op:'save',key:k,value:JSON.stringify(v)}); } };
if(FOLDERS.moves.length!==(STATE.foldersSeen||0)){ for(const k of Rehome.KEYS) if(STATE[k]) store.set(k,STATE[k]); store.set('foldersSeen',FOLDERS.moves.length); }
if(Rehome.projects([STATE], lateMoves, projects)) for(const k of Rehome.KEYS) if(STATE[k]) store.set(k,STATE[k]);
const isAdded = path => FOLDERS.added.some(a=>a.f===path||a.f.startsWith(path+'/'));
const chosen = project => [store.get('projectProfile',{})[project],store.get('profile')].find(id=>PROFILES.some(p=>p.id===id))||PROFILES[0]?.id;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const look = Object.assign({accent:'#a584ff',density:'cosy',motion:calm?0:.75,view:'graph'}, store.get('look',{}));
const S = {view:look.view,back:'graph',space:null,sel:projects[0]?.id||'d:~',q:'',sort:'recent',level:'overview',links:true,focus:null,treeOpen:new Set([...GROUPS,projects[0]?.id]),pins:store.get('pins2',{})};
if(S.view==='tree') S.view='appr'; /* the tab that took Tree's place */
if(['graph','tree','grid'].includes(location.hash.slice(1))) S.view=location.hash.slice(1);

const hit = s => !S.q || s.toLowerCase().includes(S.q);
const matches = p => hit(p.name) ? p.chats : p.chats.filter(c=>hit(c.t));
const visible = () => projects.filter(p=>(!S.space||p.group===S.space)&&(hit(p.name)||p.chats.some(c=>hit(c.t))));
const sorted = a => [...a].sort(S.sort==='name'?(x,y)=>x.name.localeCompare(y.name):S.sort==='size'?(x,y)=>y.chats.length-x.chats.length:(x,y)=>x.d-y.d);
const lit = s => { if(!S.q) return esc(s); const i=s.toLowerCase().indexOf(S.q); return i<0?esc(s):esc(s.slice(0,i))+'<mark>'+esc(s.slice(i,i+S.q.length))+'</mark>'+esc(s.slice(i+S.q.length)); };

/* Each project's picture is drawn from its own chats: closer to the centre means more recent. */
function picture(p){ const W=300,H=126; let lines='',dots='';
  p.chats.slice(0,34).forEach((c,i)=>{ const a=i*2.39996+p.name.length, r=.2+.78*Math.min(1,Math.log1p(c.d)/5.3);
    const x=(W/2+Math.cos(a)*r*128).toFixed(1), y=(H/2+Math.sin(a)*r*52).toFixed(1), col=FAMILY[family(c.m)].c, h=heat(c.d);
    lines+=`<path d="M${W/2} ${H/2}L${x} ${y}" stroke="${col}" stroke-opacity="${.1+h*.28}"/>`;
    dots+=`<circle cx="${x}" cy="${y}" r="${3+h*5}" fill="${col}" opacity="${h*.2}"/><circle cx="${x}" cy="${y}" r="${1.5+h*1.4}" fill="${col}" opacity="${.35+h*.65}"/>`; });
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${lines}${dots}<circle cx="150" cy="63" r="11" fill="${look.accent}" opacity=".2"/><circle cx="150" cy="63" r="4.5" fill="#fff"/></svg>`; }

function chatRow(c,lv){ return `<div class="row ${S.sel===c.id?'on':''}" role="treeitem" tabindex="-1" style="--lv:${lv}" data-sel="${c.id}" data-dbl="${c.id}"><span>${lv?'<i class="tw"></i>':''}${lamp(c)}<span class="clip">${lit(c.t)}</span>${c.x?'<span class="moved">Folder not found</span>':''}</span><span class="meta clip hide">${esc(nice(c.m))}</span>${lv?`<span class="meta r num hide">${c.n.toLocaleString()}</span>`:''}<span class="meta r">${ago(c.d)}</span></div>`; }
const twist='<svg class="tw" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m4 2 4 4-4 4"/></svg>';
function branch(key,lv,cls,label,meta){ const o=S.q||S.treeOpen.has(key);
  return `<div class="row ${o?'open':''} ${S.sel===key?'on':''}" role="treeitem" aria-expanded="${!!o}" tabindex="-1" style="--lv:${lv}" data-twist="${esc(key)}"><span>${twist}<span class="clip ${cls}">${label}</span></span><span class="meta hide">${meta[0]||''}</span><span class="meta r hide num">${meta[1]||''}</span><span class="meta r">${meta[2]||''}</span></div>`; }
/* redraws a list so rows that stay slide to their new place and new ones fade in */
function glide(rows,redraw){
  const name=r=>r.dataset.twist||r.dataset.sel||r.dataset.open||r.textContent, was=new Map([...document.querySelectorAll(rows)].map(r=>[name(r),r.getBoundingClientRect().top]));
  redraw(); if(calm) return;
  for(const r of document.querySelectorAll(rows)){ const to=r.getBoundingClientRect().top, from=was.get(name(r)); if(to>innerHeight||to<0) continue;
    if(from===undefined) r.animate([{opacity:0,transform:'translateY(-8px)'},{opacity:1,transform:'none'}],{duration:200,easing:'ease-out'});
    else if(Math.abs(from-to)>1) r.animate([{transform:`translateY(${from-to}px)`},{transform:'none'}],{duration:240,easing:'cubic-bezier(.32,.72,0,1)'}); } }
function treeHtml(){
  const list=visible(); let h='';
  for(const g of GROUPS){ const ps=sorted(list.filter(p=>p.group===g)); if(!ps.length) continue;
    h+=branch(g,0,'space',esc(g),[]); if(!S.q&&!S.treeOpen.has(g)) continue;
    for(const p of ps){ h+=branch(p.id,1,'proj',lit(p.name),[esc(p.model),plural(p.chats.length,'chat'),ago(p.d)]); if(!S.q&&!S.treeOpen.has(p.id)) continue;
      const cs=matches(p);
      if(p.folders.length<2) h+=cs.map(c=>chatRow(c,2)).join('');
      else for(const f of p.folders){ const fc=cs.filter(c=>c.f===f); if(!fc.length) continue; const key=p.id+'|'+f, gone=fc[0].x;
        h+=branch(key,2,'',esc(f.trim().split('/').pop())+(gone?' <span class="moved">Folder not found</span>':''),['',plural(fc.length,'chat'),ago(fc[0].d)]);
        if(S.q||S.treeOpen.has(key)) h+=fc.map(c=>chatRow(c,3)).join(''); } } }
  return h; }
function drawTree(){
  const h=treeHtml();
  $('#tree').innerHTML=`<div class="pad"><div class="headline"><h1 class="grow">${esc(S.space||'All work')}</h1>${sortBox()}<button class="plain" data-act="foldall">Collapse all</button></div>
  ${h?`<div class="row cols"><span>Name</span><span class="hide">Model</span><span class="r hide">Messages</span><span class="r">Last active</span></div><div role="tree" aria-label="Projects and chats">${h}</div>`:nothing()}</div>`;
  const first=$('#tree .row.on[role]')||$('#tree .row[role]'); if(first) first.tabIndex=0;
}
const nothing=()=>!projects.length?`<div class="none">No chats on this Mac yet. Start one and it will show up here.<br><br><button class="primary" data-act="new">New chat</button></div>`:`<div class="none">Nothing matches “${esc(S.q)}”. Try a project name or a word from the chat title.</div>`;
const sortBox=()=>`<select data-sort aria-label="Sort by">${[['recent','Most recent'],['name','Name'],['size','Most chats']].map(([v,n])=>`<option value="${v}" ${S.sort===v?'selected':''}>${n}</option>`).join('')}</select>`;

const notes={};
function drawProject(){
  const p=P[S.sel]||folderProject(S.sel)||P[C[S.sel]?.pid]; if(!p) return setView('grid');
  const cs=matches(p), gone=p.chats.filter(c=>c.x).length, sets=subjectsOf(p).map(s=>[s.name,s.ids.map(id=>C[id]).filter(c=>cs.includes(c))]).filter(x=>x[1].length);
  $('#project').innerHTML=`<div class="pad"><button class="soft" data-act="back">Back to ${S.back}</button>
  <div class="hero">${picture(p)}<div class="grow"><h1>${esc(p.name)}</h1><p class="soft">${esc(p.about)}</p></div><button class="primary" data-act="new">New chat</button></div>
  <div class="ws"><div>${cs.length?`<h2>Pick up where you left off</h2>${chatRow(cs[0],0)}${sets.map(([n,l])=>`<h2>${esc(n)}</h2>${l.map(c=>chatRow(c,0)).join('')}`).join('')}`:nothing()}</div>
  <div class="stack" style="gap:16px">${gone?`<div class="warnbox"><span>${plural(gone,'chat')} point to a folder that has moved or been deleted, so they can’t be reopened.</span><button class="plain" data-folderdo="relink" data-path="${esc(p.chats.find(c=>c.x).f)}" data-choices="${esc(JSON.stringify([...new Set(p.chats.filter(c=>c.x).map(c=>c.f))]))}">Relink…</button></div>`:''}
  <label class="stack soft small">Setup for this project<select data-projprofile="${esc(p.name)}" aria-label="Setup for this project">${profileOptions(chosen(p.name))}</select></label>
  <div class="stack small"><span class="soft">${p.folders.length>1?'Folders':'Folder'}</span>${p.folders.map(f=>`<span style="overflow-wrap:anywhere">${esc(f)}</span>`).join('')}</div>
  <label class="stack soft small">Notes<textarea data-note="${p.id}" placeholder="Anything to remember about this project" style="color:var(--text)">${esc(notes[p.id]||'')}</textarea></label></div></div></div>`;
}
/* setups that can reopen this chat: those sharing your history, or the one setup that holds it */
const resumeList = () => PROFILES; /* any setup can carry on any chat; one with its own history gets a copy */
const resumeProfile = (c,want) => { if(want) return want; const mine=chosen(P[c.pid].name), same=p=>storeOf(p)===(c.only||''); return same(setupOf(mine))?mine:(PROFILES.find(same)?.id||mine); };
const profileOptions = (sel,list=PROFILES) => list.map(m=>`<option value="${esc(m.id)}" ${m.id===sel?'selected':''}>${esc(m.name)}</option>`).join('');

function drawInfo(){
  const el=$('#info'), id=S.sel||'', c=C[id], p=P[id]; let h='';
  if(S.view==='grid'&&S.peek!==id){ el.hidden=true; el.innerHTML=''; return; }
  if(c) return;
  if(p&&S.view!=='project'){ h=`<h2>${esc(p.name)}</h2><p class="soft">${esc(p.about)}</p><dl><dt>Chats</dt><dd>${p.chats.length}</dd><dt>Last active</dt><dd>${ago(p.d)}</dd><dt>Usual model</dt><dd>${esc(p.model)}</dd><dt>Folder</dt><dd>${esc(p.home)}</dd></dl><button class="primary" data-act="new">New chat</button><button class="plain" data-project="${p.id}">Open project</button><button class="plain" data-pin="P:${esc(p.name)}">Add to desktop</button>
    <div><p class="soft small" style="padding-bottom:4px">Latest chats</p>${p.chats.slice(0,5).map(c=>`<button class="item" style="margin:0 -8px;width:calc(100% + 16px)" data-sel="${c.id}">${lamp(c)}<span class="clip">${esc(c.t)}</span></button>`).join('')}</div>`; }
  else if(id.startsWith('d:')&&(S.view==='graph'||S.view==='grid')){ const n=NODES.get(id), pr=n.best&&P[n.best.pid]; h=`<h2>${esc(n.name)}</h2>${editing?'<p class="soft small">Edit mode. Drag a folder onto another to move it there, or between its neighbours to change the order. Double-click a name to rename it. This is only how the graph looks: your real folders stay as they are.</p>':''}<dl><dt>Chats here</dt><dd>${n.chats.length}</dd><dt>Further up</dt><dd>${n.total-n.chats.length}</dd><dt>Last active</dt><dd>${n.best?ago(n.d):'No chats yet'}</dd><dt>On disk</dt><dd>${n.path?esc(n.path):'Graph only, not a real folder'}</dd>${n.parent&&(n.parent!==n.real||n.name!==n.name0)?`<dt>In graph</dt><dd>${esc(n.name)}, under ${esc(n.parent.name)}</dd>`:''}</dl>`
    +(n.lost?'<div class="warnbox"><span>This folder has moved or been deleted, so its chats can’t be reopened.</span><button class="plain" data-folderdo="relink" data-path="'+esc(n.path)+'">Relink…</button></div>':'')
    +(n.path&&!editing?`<button class="plain" data-foldermenu="${esc(n.id)}" aria-haspopup="menu">Folder options</button>`:'')
    +(n.path&&n!==ROOT&&thing(n.id)?`<button class="plain" data-pin="${esc(n.id)}">Add to desktop</button>`:'')
    +(S.view!=='graph'?'':n.chats.length?`<button class="primary" data-act="new">New chat</button><button class="plain" data-project="${pr.id}">Open ${esc(pr.name)}</button><p class="soft small">Chats are grouped by subject${SUB[n.id]?'':', suggested from their names'}. Drag a card to another stack, or onto the area at the top to start a new subject. Double-click a subject name to rename it.</p>${SUB[n.id]?'<button class="plain" data-act="resetsubj">Go back to suggested subjects</button>':''}`:editing?'':(n.path&&!n.lost?'<button class="primary" data-act="new">New chat</button>':'')+(n.kids.length?'<p class="soft small">No chats were run in this folder itself. Follow its branches upwards.</p>':'<p class="soft small">No chats here yet.</p>')); }
  else if(id.startsWith('m:')){ const m=PROFILES.find(m=>m.id===id.slice(2)); if(m) h=`<h2>${esc(m.name)}</h2><p class="soft">${esc(m.note||'')}</p><dl><dt>Runs</dt><dd>${esc(m.command.replace(' "$@"',''))}</dd></dl>${m.id===chosen()?'<p class="soft small">New and reopened chats use this unless a project says otherwise.</p>':`<button class="primary" data-useprofile="${esc(m.id)}">Make this my usual</button>`}<button class="plain" data-act="editprofiles">Edit setups file</button>`; }
  el.hidden=!h; el.classList.toggle('full',!!S.full); el.innerHTML=h?`<div class="dockbtns"><button data-more aria-expanded="${!!S.full}">${S.full?'Less':'Details'}</button><button data-act="closeinfo" title="Close" aria-label="Close">✕</button></div>${h}`:'';
  el.querySelector('[data-more]')?.addEventListener('click',e=>{ e.stopPropagation(); S.full=!S.full; drawInfo(); });
}

function setView(v){ try{ App.look(); }catch{} if(v==='project'&&S.view!=='project') S.back=S.view; if(v==='graph'&&S.view!=='graph'){ const p=P[C[S.sel]?.pid||S.sel]; if(p){ const id=C[S.sel]?S.sel:p.chats[0].id; S.view=v; const sel=!!C[S.sel]; requestAnimationFrame(()=>requestAnimationFrame(()=>showInGraph(id,sel))); } } S.view=v; render(); try{ App.saveSession(); }catch{} }
function render(){ $('#empty').hidden=!!projects.length; if(!projects.length) $('#empty').innerHTML=nothing(); if(S.view!=='grid'&&arranging){ fillGaps(); arranging=false; }
  for(const v of ['graph','tree','grid','project','term','cmds']) $('#'+v).hidden=S.view!==v&&!(v==='term'&&S.view==='appr');
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===(S.view==='project'?S.back:S.view)));
  if(typeof drawNav==='function') drawNav(); if(typeof Approvals!=='undefined'&&S.view!=='appr') Approvals.view(false); if(['term','cmds','appr'].includes(S.view)){ $('#info').hidden=true; if(S.view==='cmds') App.drawCommands(); else App.draw(); if(S.view==='appr') Approvals.view(true); return; } drawInfo();
  if(S.view==='tree') drawTree(); else if(S.view==='grid') drawGrid(); else if(S.view==='project') drawProject(); else layout();
}
let toastT; const toast=m=>{ const t=$('#toast'); t.textContent=m; t.hidden=false; clearTimeout(toastT); toastT=setTimeout(()=>t.hidden=true,5200); };
function resume(id,o){ if($('#dlgChats').open) $('#dlgChats').close(); try { App.open(id,o); } catch (err) { toast('That chat could not open: ' + (err && err.message || err)); } }
/* A double-click opens a chat. The first click can reshuffle a stack, so the second counts by where you clicked, not what is there now. */
let tapped={id:null,at:0,x:0,y:0}, point={x:0,y:0}, again=null;
const recent2=()=>tapped.id&&Date.now()-tapped.at<600;
function tap(id){ if(recent2()&&tapped.id===id){ tapped.id=null; resume(id); return true; } tapped={id,at:Date.now(),...point}; return false; }
addEventListener('pointerdown',e=>{ if(e.button) return; point={x:e.clientX,y:e.clientY}; again=recent2()&&Math.hypot(point.x-tapped.x,point.y-tapped.y)<9?tapped.id:null; if(again){ e.stopPropagation(); e.preventDefault(); } },true);
addEventListener('pointerup',e=>{ if(!again) return; e.stopPropagation(); const id=again; again=null; tapped.id=null; resume(id); },true);

/* Suggest subjects for a project's chats: shared name prefixes first, then quick side questions, then shared words. */
const STOP=new Set('the and for with from into your our out via new setup set-up set up fork fix fixes full part plan plans system options management managment manager overview build building app apps project projects claude code chat chats help using use test testing issue issues add update general can try this that just what why which any also about'.split(' '));
const title=w=>w==='n8n'?'n8n':w.length<4&&w===w.toUpperCase()?w:w[0].toUpperCase()+w.slice(1);
function suggestSubjects(chats,project){
  if(chats.length<4) return [{name:'Chats',ids:chats.map(c=>c.id)}];
  const own=new Set([...project.toLowerCase().split(/[^a-z0-9]+/),project.split(/\s+/).map(w=>w[0]).join('').toLowerCase()]), out=[], take=(name,ids)=>{ out.push({name,ids}); left=left.filter(id=>!ids.includes(id)); };
  let left=chats.map(c=>c.id); const by=new Map(chats.map(c=>[c.id,c.t.replace(/\(fork[^)]*\)|⑂/g,'').trim()]));
  const prefix=new Map(); for(const id of left){ const m=by.get(id).match(/^([^:\-]{2,16}?)\s+-\s/); if(m&&!own.has(m[1].toLowerCase())&&m[1].toLowerCase()!==project.toLowerCase()) (prefix.get(m[1].toLowerCase())||prefix.set(m[1].toLowerCase(),[]).get(m[1].toLowerCase())).push(id); }
  for(const [k,ids] of [...prefix].sort((a,b)=>b[1].length-a[1].length)) if(ids.length>=2&&ids.length<=chats.length*.7) take(by.get(ids[0]).split(/\s+-\s/)[0],ids);
  const quick=left.filter(id=>/^btw\b/i.test(by.get(id))); if(quick.length>=2) take('Quick questions',quick);
  const words=new Map(left.map(id=>{ const s=by.get(id).replace(/^[^:\-]{2,16}?\s+-\s/,''); return [id,new Set(s.toLowerCase().split(/[^a-z0-9\-]+|\s-\s/).map(w=>w.replace(/^-+|-+$/g,'')).filter(w=>w.length>2&&!STOP.has(w)&&!own.has(w)).map(w=>w.length>4&&w.endsWith('s')?w.slice(0,-1):w))]; }));
  while(out.length<6&&left.length){ const count=new Map(); for(const id of left) for(const w of words.get(id)) count.set(w,(count.get(w)||0)+1);
    const [w,n]=[...count].sort((a,b)=>b[1]-a[1])[0]||[]; if(!w||n<2) break; take(title(w),left.filter(id=>words.get(id).has(w))); }
  if(left.length) out.push({name:out.length?'Other':'Chats',ids:left}); return out; }
/* ---------- Graph: your real folders, grown upwards. Chats show only inside the selected folder. The shape stays put; branches only slide apart to make room. ---------- */
const cv=$('#cv'), ctx=cv.getContext('2d'), area=$('#graph'); let W=0,H=0,hover=null,open=null,ptr=null,scrub=null,carry=null;
const CW=204,CH=58,HEAD=30,PEEK=46,LEVEL=104;
const MINCARD=236/CW; /* opening a folder never leaves its chat cards smaller than this on screen */
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), still=()=>calm||look.motion===0, shortAgo=d=>ago(d).replace(/ days? ago/,'d ago').replace(/ months? ago/,'mo ago');
const view={x:0,y:0,z:0}, cam={x:0,y:0,z:1,ready:false}, TREE={top:-400,min:-400,max:400,bottom:40}, recent={}, K=new Map(), HD=new Map();
/* ----- the folder tree: read from where each chat was run, then your own edits applied on top (the real folders are never touched) ----- */
const NODES=new Map(), NODE_OF={};
const mk=(id,path,name,parent)=>{ const n={id,path,name0:name,name,real:parent,parent,kids:[],chats:[],x:0,y:0,tx:0,ty:0,sx:0,sy:0,ph:NODES.size*1.7,stacks:[],chatH:0}; NODES.set(id,n); parent?.kids.push(n); return n; };
const TOP=DATA.length&&DATA.every(p=>p.chats.every(c=>c.f==='~/Documents'||c.f.startsWith('~/Documents/')))?'~/Documents':'~';
const ROOT=mk('d:'+TOP,TOP,TOP==='~'?'Home':'Documents',null);
/* put a chat on the folder it was run in, making any folders not seen yet; REAL lists every real folder */
const REAL=[ROOT];
function grow(f){ let n=ROOT; const base=f===ROOT.path||f.startsWith(ROOT.path+'/')?ROOT.path:f.startsWith('/')?'':'~'; let path=base; /* outside your home folder, a folder keeps its own full path */
  const step=(to,name)=>{ let next=NODES.get('d:'+to); if(!next){ next=mk('d:'+to,to,name,n); REAL.push(next); } n=next; };
  if(base==='~'&&f==='~'&&ROOT.path!=='~') step('~','Home');
  for(const seg of f.slice(base.length).split('/').filter(Boolean)) step(path+='/'+seg,seg.trim());
  return n; }
function plant(c){ const n=grow(c.f); n.chats.push(c); NODE_OF[c.id]=n; }
projects.flatMap(p=>p.chats).forEach(plant); for(const a of FOLDERS.added) grow(a.f);
function sum(n){ n.kids.forEach(sum); n.chats.sort((a,b)=>a.d-b.d);
  n.best=[...n.chats,...n.kids.map(k=>k.best).filter(Boolean)].sort((a,b)=>a.d-b.d)[0]; n.d=n.best?n.best.d:999; n.total=n.chats.length+n.kids.reduce((a,k)=>a+k.total,0);
  n.h=heat(n.d); n.col=n.best?FAMILY[family(n.best.m)].c:'#8f8aa8'; n.lost=n.chats.length?n.chats.every(c=>c.x):FOLDERS.added.some(a=>a.x&&'d:'+a.f===n.id); }
const trail=n=>{ const s=new Set(); for(;n;n=n.parent) s.add(n); return s; };
const under=(n,top)=>{ for(n=n.parent;n;n=n.parent) if(n===top) return true; return false; };
ctx.font='600 13px -apple-system,sans-serif';
function dress(n){ n.pw=Math.min(206,ctx.measureText(n.name).width+(n.chats.length?62:42)); n.r=n===ROOT?14:7+Math.sqrt(n.chats.length)*.7;
  if(!n.el){ n.el=document.createElement('button'); n.el.dataset.node=n.id; $('#boxes').append(n.el); }
  n.el.className='ptitle'+(n===ROOT?' big':'')+(n.lost?' lost':''); n.el.innerHTML=`<s></s><b>${esc(n.name)}</b>${n.chats.length?`<i>${n.chats.length}</i>`:''}${n.kids.length?`<em>▸${n.kids.length}</em>`:''}`; }
const nodeHit=n=>!S.q||hit(n.name)||n.chats.some(c=>hit(c.t)||hit(P[c.pid].name));

/* ----- subjects inside the open folder: suggested from chat names until you change them ----- */
const SUB=store.get('foldersubjects',{}), guessed={};
function subjectsOf(n){ const saved=SUB[n.id]; if(!saved) return guessed[n.id]||=suggestSubjects(n.chats,P[n.chats[0].pid].name).map((s,i)=>({...s,key:'s'+i}));
  const known=new Set(saved.flatMap(s=>s.ids)), fresh=n.chats.filter(c=>!known.has(c.id)).map(c=>c.id); let list=saved.map(s=>({...s,ids:s.ids.filter(id=>NODE_OF[id]===n)})).filter(s=>s.ids.length);
  if(fresh.length){ const o=list.find(s=>s.name==='Other'); o?o.ids.unshift(...fresh):list.push({key:'s'+Date.now(),name:'Other',ids:fresh}); } return list; }
for(const k in SUB) if(SUB[k].some(s=>s.ids.some(id=>/^p\d+c\d+$/.test(id)))) delete SUB[k];
function saveSubjects(n,list){ SUB[n.id]=list.filter(s=>s.ids.length); store.set('foldersubjects',SUB); }
function moveChat(id,toKey,index){ const n=NODE_OF[id], list=subjectsOf(n).map(s=>({...s,ids:s.ids.filter(x=>x!==id)}));
  let to=list.find(s=>s.key===toKey); if(!to){ to={key:toKey,name:'New subject',ids:[]}; list.push(to); } to.ids.splice(clamp(index,0,to.ids.length),0,id); saveSubjects(n,list); }
function nudge(id,dy,dx){ const n=NODE_OF[id], list=subjectsOf(n), si=list.findIndex(s=>s.ids.includes(id)), s=list[si], i=s.ids.indexOf(id);
  if(dx){ const t=list[si+dx]; if(!t) return; moveChat(id,t.key,0); } else { if(i-dy<0||i-dy>=s.ids.length) return; moveChat(id,s.key,i-dy); } S.sel=id; recent[n.id]=id; render(); }
function rename(key,tries=0){ requestAnimationFrame(()=>{ const el=document.querySelector(`.sname[data-subject="${key}"]`); if(!el||tries>90) return; if(el.contentEditable!=='true'){ el.dataset.was=el.textContent; el.contentEditable='true'; } el.focus(); if(document.activeElement===el) getSelection().selectAllChildren(el); else rename(key,tries+1); }); }
function renamed(el,keep){ if(el.contentEditable!=='true') return; el.contentEditable='false'; const name=el.textContent.trim(); if(keep||!name){ el.textContent=el.dataset.was; return; }
  saveSubjects(open,subjectsOf(open).map(s=>s.key===el.dataset.subject?{...s,name}:s)); render(); }

/* ----- layout: pack folders tightly. Your current branch runs straight up; the others tuck in beside it, higher up if that saves width. ----- */
const PAD=12;
/* ----- your folders, plus your edits ----- */
sum(ROOT); REAL.forEach(dress);
const EDITS=Object.assign({parent:{},name:{},order:{},added:[]},store.get('tree',{})), PAST=[];
function rebuild(){ const keep=new Set(REAL.map(n=>n.id));
  for(const a of EDITS.added){ keep.add(a.id); if(!NODES.has(a.id)) mk(a.id,null,a.name,null); }
  for(const [id,n] of NODES) if(!keep.has(id)){ n.el?.remove(); NODES.delete(id); }
  for(const n of NODES.values()){ n.kids=[]; n.parent=n.real; }
  for(const a of EDITS.added) NODES.get(a.id).parent=NODES.get(a.parent)||ROOT;
  for(const [id,to] of Object.entries(EDITS.parent)){ const n=NODES.get(id), t=NODES.get(to); if(n&&t&&n!==ROOT&&n!==t&&!under(t,n)) n.parent=t; }
  for(const n of NODES.values()){ n.parent?.kids.push(n); n.name=EDITS.name[n.id]||n.name0; }
  sum(ROOT); for(const n of NODES.values()) dress(n); }

/* folders were added, renamed, moved or taken away: grow the whole map again, keeping your place in it */
function regrow(swap=x=>x){
  const was=new Map([...NODES.values()].map(n=>[swap(n.id),n])), at=swap(AT.id), in_=open&&swap(open.id), called=naming&&swap(naming.id); if(S.sel) S.sel=swap(S.sel); if(S.peek) S.peek=swap(S.peek);
  for(const [id,n] of NODES) if(n!==ROOT){ n.el?.remove(); NODES.delete(id); }
  ROOT.kids=[]; ROOT.chats=[]; REAL.length=1; for(const o of [NODE_OF,guessed]) for(const k in o) delete o[k];
  projects.flatMap(p=>p.chats).forEach(plant); for(const a of FOLDERS.added) grow(a.f);
  rebuild();
  for(const n of NODES.values()){ const o=was.get(n.id); if(o&&o!==n) Object.assign(n,{x:o.x,y:o.y,tx:o.tx,ty:o.ty,sx:o.sx,sy:o.sy,k:o.k,ph:o.ph}); }
  open=NODES.get(in_)||null; if(open&&!open.chats.length) open=null; AT=NODES.get(at)||ROOT; hover=scrub=drag=carry=null; naming=NODES.get(called)||null; if(!naming) $('#nameBox').hidden=true; PAST.length=PASTD.length=0;
  if(S.sel?.startsWith('d:')&&!NODES.has(S.sel)) S.sel=ROOT.id;
  layout(); /* the new folders need their sizes before the next frame: while you edit, nothing else draws them again */ }

/* ----- the shape: every folder sits directly above the folder it lives in, A to Z. A crowded folder is a side list until you go into it. ----- */
const FAN=10, HGAP=4, STEP=18, IND=22, GAPS=20;
const STAG=LEVEL/2, BEND=46, CLEAR=28; /* lift of every second folder, where lines turn, extra room beside your branch */
let AT=ROOT; /* the folder you are in */
const order=p=>{ const o=EDITS.order[p.id]||[], at=k=>(o.indexOf(k.id)+1)||1e9; return [...p.kids].sort((a,b)=>at(a)-at(b)||a.name.localeCompare(b.name,undefined,{numeric:true})); };
const stacked=n=>n.kids.length>FAN&&AT!==n&&!under(AT,n);
/* use: every chat in the folder and everything above it, weighted by the days you came back to it and how recently */
const used=c=>(1+c.days)*(.2+.8*.5**(c.d/14));
function weigh(){ const all=[...NODES.values()]; (function total(n){ n.use=n.chats.reduce((a,c)=>a+used(c),0)+n.kids.reduce((a,k)=>a+total(k),0); return n.use; })(ROOT);
  const ranked=all.map(n=>n.use).sort((a,b)=>a-b);
  for(const n of all){ n.pop=ranked.indexOf(n.use)/Math.max(1,ranked.length-1); const own=.5+.65*n.pop**1.6;
    /* what you have open grows to full size, and the folders just inside it grow enough to read */
    n.tk=n===AT||under(AT,n)||(S.q&&nodeHit(n))?Math.max(own,1):n.parent===AT?Math.max(own,.74+.26*n.pop):own; } }
function box(n,x,y){ const k=n.tk; if(n.side){ const near=8*k, far=(8+n.pw+(n.kids.length?30:0))*k; return n.side>0?[x-near,x+far,y-14*k,y+14*k]:[x-far,x+near,y-14*k,y+14*k]; }
  const h=Math.max(n.pw/2,20)*k; return [x-h,x+h,y-19*k,y+19*k]; }
/* lay out a folder and everything inside it; returns the space it takes, measured from the folder itself */
function place(n){ n.side=0; n.hidden=false;
  const up=n===open&&n.chatH?30+n.chatH:0, rects=[box(n,0,0)]; if(up) rects.push([-CW/2-8,CW/2+8,-up,-24]);
  const kids=order(n); if(!kids.length) return rects;
  if(stacked(n)){ const ys=[]; for(let i=kids.length-1;i>=0;i--){ const k=kids[i].tk, one=kids[i+1], two=kids[i+2]; ys[i]=one?Math.min(ys[i+1]-STEP*(k+one.tk)/2,two?ys[i+2]-16*(k+two.tk)-3:1e9):-up-LEVEL; }
    kids.forEach((k,i)=>{ k.side=i%2?-1:1; k.hidden=false; k.rx=k.side*IND; k.ry=ys[i]; rects.push(box(k,k.rx,k.ry)); (function hide(m){ for(const c of m.kids){ c.hidden=true; c.side=0; hide(c); } })(k); }); return rects; }
  const row=[], xs=[]; /* pack each subfolder as close to the one before it as it can go without touching */
  const parts=kids.map((k,i)=>{ const lift=i%2?STAG:0; k.lift=lift;
    let part=place(k).map(b=>[b[0],b[1],b[2]-lift,b[3]-lift]); part.push([-3,3,-lift,LEVEL-BEND]); /* its own line down counts as taken space */
    if(k===AT||under(AT,k)) part=part.map(b=>[b[0]-CLEAR,b[1]+CLEAR,b[2],b[3]]); /* your branch pushes its neighbours aside */
    let x=xs.length?xs.at(-1)+10:0; for(const a of row) for(const b of part) if(b[2]<a[3]+4&&a[2]<b[3]+4) x=Math.max(x,a[1]-b[0]+HGAP);
    xs.push(x); for(const b of part) row.push([b[0]+x,b[1]+x,b[2],b[3]]); return part; });
  const mid=(xs[0]+xs.at(-1))/2;
  kids.forEach((k,i)=>{ k.rx=xs[i]-mid; k.ry=-up-LEVEL-k.lift; for(const b of parts[i]) rects.push([b[0]+k.rx,b[1]+k.rx,b[2]-up-LEVEL,b[3]-up-LEVEL]); });
  rects.push([Math.min(0,xs[0]-mid)-3,Math.max(0,xs.at(-1)-mid)+3,-up-BEND,-up-14]); /* where the lines fan out */
  return rects; }
function relayout(){ const c=NODES.get(S.sel)||NODE_OF[S.sel]; if(c) AT=c; if(!NODES.has(AT.id)) AT=ROOT;
  for(const n of NODES.values()){ n.stacks=[]; n.chatH=0; }
  if(open){ open.stacks=subjectsOf(open).map(s=>({key:s.key,name:s.name,ids:s.ids.filter(id=>C[id])})).filter(s=>s.ids.length);
    const behind=Math.max(1,open.stacks.reduce((a,s)=>a+s.ids.length-1,0)), peek=clamp(((H||900)-340)/(MINCARD*behind),30,PEEK);
    let sb=-30, gap=0; for(const s of open.stacks){ s.peek=peek; s.n=s.ids.length; s.gap=s.ids.indexOf(S.sel); const extra=s.gap>0?CH-peek:0; gap+=extra; s.h=HEAD+(s.n-1)*peek+CH+extra; open.chatH+=s.h+GAPS; s.sb=sb; sb-=s.h+GAPS; } open.chatH+=CH-peek-gap; }
  weigh(); const rects=place(ROOT);
  (function walk(n,x,y){ n.tx=x; n.ty=y; for(const k of n.kids) k.hidden?walk(k,x,y):walk(k,x+k.rx,y+k.ry); })(ROOT,0,0);
  TREE.min=Math.min(...rects.map(r=>r[0])); TREE.max=Math.max(...rects.map(r=>r[1])); TREE.top=Math.min(...rects.map(r=>r[2])); TREE.bottom=Math.max(...rects.map(r=>r[3])); }
rebuild();

const cardY=(s,j)=>s.sb-CH/2-j*s.peek-(s.gap>0&&j>=s.gap?CH-s.peek:0);
function cardHtml(c){ return `<span class="ct">${lamp(c)}<b class="clip">${lit(brief(brief(c.t,P[c.pid].name),open?.name||P[c.pid].name))}</b><i>${shortAgo(c.d)}</i></span><span class="cm">${c.x?'<span class="moved">Folder not found</span>':esc(nice(c.m))}</span>`; }
function crumbs(){ const chain=[]; for(let n=AT;n;n=n.parent) chain.unshift(n); const show=chain.length>3?[chain[0],null,...chain.slice(-2)]:chain, html=show.map(n=>n?`<button type="button" data-go="${esc(n.id)}">${esc(n.name)}</button>`:'<span>…</span>').join('<span>›</span>'), el=$('#crumbs'); if(el.dataset.h!==html) el.innerHTML=el.dataset.h=html; }
function layout(){ if(!W) return; relayout(); crumbs();
  const live=new Set(), liveHd=new Set();
  if(open) for(const s of open.stacks){ const key=open.id+'|'+s.key; liveHd.add(key); let el=HD.get(key); if(!el){ el=document.createElement('div'); el.className='shead'; el.innerHTML='<span class="sname"></span><span class="soft num"></span>'; $('#boxes').append(el); HD.set(key,el); }
    const nm=el.firstChild; nm.dataset.subject=s.key; if(nm.contentEditable!=='true'&&nm.textContent!==s.name) nm.textContent=s.name; el.lastChild.textContent=s.n;
    for(const id of s.ids){ const c=C[id]; let k=K.get(id); if(!k){ const el=document.createElement('div'); el.className='c2'; el.tabIndex=0; el.setAttribute('role','button'); el.dataset.chat=id; el.style.cssText=`--c:${FAMILY[family(c.m)].c};--o:${heat(c.d)}`; $('#boxes').append(el); k={id,c,el,x:0,y:0,init:false,html:''}; K.set(id,k); }
      const h=cardHtml(c); if(k.html!==h) k.el.innerHTML=k.html=h; k.el.classList.toggle('lost',!!c.x); k.el.classList.toggle('on',S.sel===id); k.el.setAttribute('aria-label',`${c.t}. In ${s.name}. Alt and arrow keys move it.`); live.add(id); } }
  for(const [id,k] of K) if(!live.has(id)){ k.el.remove(); K.delete(id); }
  for(const [key,el] of HD) if(!liveHd.has(key)){ el.remove(); HD.delete(key); } }

/* ----- camera: scrolling moves the graph. Nothing else does. ----- */
const X=x=>W/2+(x-cam.x)*cam.z, Y=y=>H/2+(y-cam.y)*cam.z;
const startZ=()=>W<700?.8:1, minZ=()=>Math.min(startZ(),clamp(Math.min((W-60)/(TREE.max-TREE.min+40),(H-200)/(TREE.bottom-TREE.top+80)),.2,1)), maxZ=1.3;
const yBottom=z=>TREE.bottom-(H/2-80)/z, yTop=z=>Math.min(yBottom(z),TREE.top+(H/2-130)/z);
/* where a folder with open chats rests: the fan in the middle of the window, or its newest end near the bottom when it is taller than the space */
const dockH=()=>{ const i=$('#info'); return innerWidth<=1080&&!i.hidden&&!i.classList.contains('full')?i.offsetHeight+14:14; };
function rest(n,z=view.z){ const a=area.getBoundingClientRect(), half=CW*z/2+12, x=clamp(innerWidth/2-a.left,half,Math.max(half,W-half));
  const above=(30+n.chatH)*z, below=20*z, top=56, bottom=H-dockH();
  const y=above+below>bottom-top?bottom-below:clamp(innerHeight/2-a.top+(above-below)/2,top+above,bottom-below); return {x,y}; }
function move(y,z=view.z){ view.z=clamp(z,minZ(),maxZ); const r=open?open.ty-(rest(open,view.z).y-H/2)/view.z:null;
  view.y=clamp(y,Math.min(yTop(view.z),r??1e9),Math.max(yBottom(view.z),r??-1e9)); }
const slide=x=>view.x=clamp(x,TREE.min-260/view.z,TREE.max+260/view.z);
/* keep a folder at this spot on screen */
function anchor(n,sx,sy,z=view.z){ view.z=clamp(z,minZ(),maxZ); view.x=n.tx-(sx-W/2)/view.z; view.y=n.ty-(sy-H/2)/view.z; }
function zoomAt(f,px=W/2,py=H/2){ const z=clamp(view.z*f,minZ(),maxZ), wx=view.x+(px-W/2)/view.z, wy=view.y+(py-H/2)/view.z; slide(wx-(px-W/2)/z); move(wy-(py-H/2)/z,z); }
const zoom=f=>zoomAt(f);

/* a gentle snap once scrolling stops: a folder that is nearly on the resting spot settles onto it. Never selects. */
let snapT=0; const SNAP=70; /* ponytail: one pull distance for trackpad and mouse; tune by feel */
function snap(){ if(carry||drag||scrub) return; let to=null, at=null, near=SNAP;
  for(const n of NODES.values()){ if(n.hidden) continue; const r=n===open?rest(n):{x:W/2,y:H*.6}, d=Math.hypot(W/2+(n.tx-view.x)*view.z-r.x, H/2+(n.ty-view.y)*view.z-r.y); if(d<near){ near=d; to=n; at=r; } }
  if(to){ slide(to.tx-(at.x-W/2)/view.z); move(to.ty-(at.y-H/2)/view.z); } }

/* ----- selecting folders: only a click (or a key, search or the sidebar) changes the selection ----- */
function openNode(n,how){ clearTimeout(snapT); if(n.parent) LAST[n.parent.id]=n.id; const sx=W/2+(n.tx-view.x)*view.z, sy=H/2+(n.ty-view.y)*view.z, z=n.kids.length>FAN||view.z<.7?Math.max(view.z,startZ()):view.z;
  open=!editing&&n.chats.length?n:null; S.sel=n.id; render();
  if(open){ view.z=clamp(Math.max(view.z,MINCARD),minZ(),maxZ); const r=rest(open); anchor(open,r.x,r.y); return; }
  const need=Math.min((n.chatH+30)*z+(n.kids.length?(LEVEL+STAG)*z+90:130),H-140), edge=Math.min(240,W/4);
  how==='jump'?anchor(n,W/2,Math.max(need,H*.6),z):anchor(n,n.kids.length>FAN?W/2:clamp(sx,edge,W-edge),clamp(sy,need,H-140),z); }
function showInGraph(id,sel){ if(!W) return; openNode(NODE_OF[id],'jump'); if(sel){ S.sel=id; render(); revealChat(id); } }
function revealChat(id){ const n=NODE_OF[id], s=n.stacks.find(s=>s.ids.includes(id)); if(!s) return; const cy=cardY(s,s.ids.indexOf(id))+n.ty, sy=H/2+(cy-view.y)*view.z; if(sy<150||sy>H-90) move(cy); }
function pickChat(id){ const n=NODE_OF[id]; recent[n.id]=id; if(open!==n&&!editing) openNode(n,'jump'); S.sel=id; render(); revealChat(id); }
function home(){ if(editing) return; AT=ROOT; open=null; S.sel=ROOT.id; S.space=null; render(); anchor(ROOT,W/2,H-110,startZ()); }
function whole(){ relayout(); view.z=minZ(); view.x=(TREE.min+TREE.max)/2; move(yBottom(view.z)); }
const current=()=>NODES.get(S.sel)||NODE_OF[S.sel]||open||ROOT;
/* arrow keys follow the folders: up goes in, down comes back out, left and right go to the folder beside */
const LAST={};
const into=n=>{ const was=NODES.get(LAST[n.id]), kids=order(n); return was?.parent===n?was:kids[Math.floor((kids.length-1)/2)]; };
const along=n=>{ for(;n.parent;n=n.parent){ const s=order(n.parent), next=s[s.indexOf(n)+1]; if(next) return next; } };
function nextTo(n,key){
  if(key==='ArrowUp') return into(n)||along(n); /* at the end of a branch, up moves on to the next one */
  if(key==='ArrowDown') return n.parent;
  const d=key==='ArrowLeft'?-1:1, sibs=n.parent?order(n.parent):[n], beside=sibs[sibs.indexOf(n)+d]; if(beside) return beside;
  const cost=m=>Math.abs(m.tx-n.tx)+Math.abs(m.ty-n.ty)*4;
  return [...NODES.values()].filter(m=>!m.hidden&&(m.tx-n.tx)*d>1&&!under(n,m)&&!under(m,n)).sort((a,b)=>cost(a)-cost(b))[0]; }
/* the walk: folder, then its chats from the bottom up, then the next folder. Shift jumps over the chats. */
const chatLine=n=>open===n&&!editing?n.stacks.flatMap(s=>s.ids):[];
const across=n=>{ if(Math.abs((n.tx-view.x)*view.z)>W/2-130) slide(n.tx); };
function toChat(id){ pickChat(id); across(NODE_OF[id]); K.get(id)?.el.focus({preventScroll:true}); }
function toFolder(n){ if(document.activeElement?.classList.contains('c2')) document.activeElement.blur(); S.sel=n.id; render(); across(n);
  const sy=H/2+(n.ty-view.y)*view.z; if(sy<150||sy>H-60) move(n.ty-H*.1/view.z); }
let HOP=null;
function step(key,skip){ clearTimeout(snapT); const n=current(), ids=chatLine(n), i=ids.indexOf(S.sel);
  if(key==='ArrowDown'&&i>=0) return skip||!i?toFolder(n):toChat(ids[i-1]);
  if(key==='ArrowUp'&&!skip&&i+1<ids.length) return toChat(ids[i+1]);
  const to=HOP&&HOP.to===n&&HOP.back===key?HOP.from:nextTo(n,key); if(!to) return; HOP={from:n,to,back:{ArrowLeft:'ArrowRight',ArrowRight:'ArrowLeft'}[key]}; openNode(to,'key');
  const above=chatLine(to); if(!skip&&key==='ArrowDown'&&to===n.parent&&above.length) toChat(above.at(-1)); }
function spaceTo(g){ S.space=g; if(S.view==='project') S.view=S.back; if(!g) return home(); render(); const p=projects.filter(p=>p.group===g).sort((a,b)=>a.d-b.d)[0]; openNode(NODE_OF[p.chats[0].id],'jump'); }
function flyToMatch(){ if(!S.q||S.view!=='graph') return; const all=[...NODES.values()].sort((a,b)=>a.d-b.d), named=all.find(n=>n.chats.length&&(hit(n.name)||hit(P[n.chats[0].pid].name)))||all.find(n=>hit(n.name)); if(named) return openNode(named,'jump');
  for(const n of all){ const c=n.chats.find(c=>hit(c.t)); if(c){ openNode(n,'jump'); return revealChat(c.id); } } }

/* ----- edit mode: rearrange the graph. Your folders on disk are never moved, made or renamed. ----- */
let editing=false, back=null, drag=null, naming=null;
function save(){ store.set('tree',EDITS); }
function change(fn){ PAST.push(JSON.stringify(EDITS)); if(PAST.length>60) PAST.shift(); fn(); save(); rebuild(); render(); }
function undo(){ const last=PAST.pop(); if(!last) return; Object.assign(EDITS,JSON.parse(last)); save(); rebuild(); if(!NODES.has(S.sel)) S.sel=ROOT.id; render(); }
function toggleEdit(){ endName(true); editing=!editing; area.classList.toggle('editing',editing); $('#editbar').hidden=!editing; $('[data-act=edit]').setAttribute('aria-pressed',editing); $('[data-act=edit]').textContent=editing?'Done':'Edit';
  const n=current(), sx=X(n.x), sy=Y(n.y); if(editing){ back=open; open=null; S.sel=n.id; render(); } else { open=n.chats.length?n:null; S.sel=n.id; render(); } anchor(n,sx,clamp(sy,120,H-140)); }
function reparent(n,to){ change(()=>{ EDITS.parent[n.id]=to.id; }); }
function addFolder(){ const to=current(), id='d:+'+Date.now(); change(()=>{ EDITS.added.push({id,name:'New folder',parent:to.id}); S.sel=to.id; }); const n=NODES.get(id); S.sel=id; render(); anchor(n,W/2,H/2); startName(n); }
function removeFolder(){ const n=current(); if(!EDITS.added.some(a=>a.id===n.id)) return toast('Only folders you added here can be removed. Your real folders always stay.');
  if(n.kids.length) return toast('Move the folders above it somewhere else first.');
  change(()=>{ EDITS.added=EDITS.added.filter(a=>a.id!==n.id); delete EDITS.parent[n.id]; delete EDITS.name[n.id]; S.sel=n.parent.id; }); }
function resetTree(){ change(()=>{ EDITS.parent={}; EDITS.name={}; EDITS.order={}; EDITS.added=[]; S.sel=ROOT.id; }); toast('Back to your real folders. Undo brings your changes back.'); }
function startName(n=current()){ if(!editing) return; naming=n; const i=$('#nameBox'); i.value=n.name; i.hidden=false; requestAnimationFrame(()=>{ i.focus(); i.select(); }); }
function endName(cancel){ const n=naming; if(!n) return; naming=null; const i=$('#nameBox'), name=i.value.trim(); i.hidden=true; if(!cancel&&name&&name!==n.name) change(()=>{ EDITS.name[n.id]=name; }); }
$('#nameBox').addEventListener('keydown',e=>{ e.stopPropagation(); if(e.key==='Enter') endName(); else if(e.key==='Escape') endName(true); });
$('#nameBox').addEventListener('blur',()=>endName());

/* ----- every frame ----- */
let prev=0;
/* a loose spring on the middle of each line: it is left behind when its end moves, then settles. Off when motion is turned down. */
function sway(n,dt){ const o=n.sw||(n.sw={x:0,y:0,vx:0,vy:0,px:n.sx,py:n.sy});
  if(still()){ o.x=o.y=o.vx=o.vy=0; } else { o.x=clamp(o.x-(n.sx-o.px)*.45,-60,60); o.y=clamp(o.y-(n.sy-o.py)*.45,-60,60);
    o.vx+=(-130*o.x-9*o.vx)*dt; o.vy+=(-130*o.y-9*o.vy)*dt; o.x+=o.vx*dt; o.y+=o.vy*dt; }
  o.px=n.sx; o.py=n.sy; return o; }
function frame(now){
  requestAnimationFrame(frame); const dt=Math.min(.05,(now-prev)/1000); prev=now; if(S.view!=='graph'||!W) return;
  const dg=carry&&carry.moving?carry:null;
  if(dg&&ptr&&!$('#newSubject').classList.contains('over')){ const v=ptr[1]<140?-1:ptr[1]>H-80?1:0; if(v){ move(view.y+v*dt*520/view.z); cardMove({clientX:dg.cx,clientY:dg.cy}); } }
  const k=still()||!cam.ready?1:1-Math.exp(-dt*9), kn=drag?.moved?1:k; cam.ready=true; cam.x+=(view.x-cam.x)*k; cam.y+=(view.y-cam.y)*k; cam.z+=(view.z-cam.z)*k;
  for(const n of NODES.values()){ n.x+=(n.tx-n.x)*kn; n.y+=(n.ty-n.y)*kn; n.k=n.k==null?n.tk:n.k+(n.tk-n.k)*kn; n.sx=X(n.x); n.sy=Y(n.y); }
  const z=cam.z, mo=look.motion, acc=look.accent, tm=now/1000, lit_=trail(current());
  /* chats of the selected folder */
  if(open) for(const s of open.stacks){ const ids=dg?s.ids.filter(i=>i!==dg.id):s.ids;
    ids.forEach((id,j)=>{ const q=K.get(id); if(!q) return; const jj=dg&&dg.to===s.key&&j>=dg.slot?j+1:j, ty=cardY(s,jj); if(!q.init){ q.y=-30; q.init=true; } q.y+=(ty-q.y)*k; q.js=jj; });
    const el=HD.get(open.id+'|'+s.key); if(el){ el.style.opacity=z<.45?0:1; el.style.pointerEvents='auto'; el.style.transform=`translate(-50%,-50%) translate(${open.sx.toFixed(1)}px,${(open.sy+(s.sb-s.h+HEAD/2)*z).toFixed(1)}px) scale(${z.toFixed(3)})`; } }
  if(open) for(const q of K.values()){ const sx=open.sx, sy=open.sy+q.y*z, dim=S.q&&!(hit(q.c.t)||hit(P[q.c.pid].name)), el=q.el;
    el.style.visibility=sy<-90||sy>H+90?'hidden':''; el.style.transform=`translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${z.toFixed(3)})`; el.style.opacity=dg&&dg.id===q.id?0:dim?.25:1; el.style.zIndex=2000-q.js; el.classList.toggle('path',recent[open.id]===q.id||S.sel===q.id); }
  /* lines: cords that hang a little and swing behind when the view moves */
  ctx.clearRect(0,0,W,H); ctx.lineCap='round';
  for(const n of NODES.values()){ const p=n.parent; if(n.hidden) continue; const o=sway(n,dt); if(!p) continue;
    const on=lit_.has(n), ax=p.sx, ay=p===open?p.sy-(30+p.chatH)*z:p.sy;
    ctx.beginPath(); ctx.moveTo(ax,ay);
    if(n.side){ ctx.quadraticCurveTo(ax+o.x,(ay+n.sy)/2+o.y,ax,n.sy+13*z); ctx.quadraticCurveTo(ax,n.sy,n.sx,n.sy); }
    else { const dx=n.sx-ax, dy=n.sy-ay, g=Math.min(40,8+Math.abs(dx)*.14+Math.abs(dy)*.03)*z; ctx.bezierCurveTo(ax+dx*.2+o.x,ay+dy*.25+g+o.y,ax+dx*.78+o.x,ay+dy*.75+g+o.y,n.sx,n.sy); }
    ctx.strokeStyle=on?acc:'#ebebf5'; ctx.lineWidth=on?2:1+1.5*n.pop**2; ctx.globalAlpha=(on?.9:.15+.2*n.pop)*(nodeHit(n)?1:.4); ctx.stroke(); }
  /* the cord between chats: only in the gaps, so nothing runs through a card */
  if(open){ const o=open.sw||sway(open,dt), x=open.sx, cord=(from,to)=>{ const a=open.sy+from*z, b=open.sy+to*z; ctx.beginPath(); ctx.moveTo(x,a); ctx.quadraticCurveTo(x+o.x*.6+5*z,(a+b)/2+o.y*.3,x,b); ctx.stroke(); };
    ctx.strokeStyle=acc; ctx.lineWidth=2; ctx.globalAlpha=.85; let from=-14;
    for(const s of open.stacks){ cord(from,s.sb); from=s.sb-s.h+HEAD; }
    if(open.kids.length) cord(from,-(30+open.chatH)); }
  ctx.globalAlpha=1;
  const s=Math.min(1,z);
  for(const n of NODES.values()){ const el=n.el, dm=nodeHit(n)?1:.3, sk=s*n.k;
    const px=n.side?n.sx+n.side*(8+n.pw/2)*sk:n.sx, py=n.sy, show=!n.hidden&&px>-120&&px<W+120&&py>-40&&py<H+40;
    el.style.visibility=show?'':'hidden'; if(n===naming){ const i=$('#nameBox'); i.style.transform=`translate(-50%,-50%) translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`; } if(!show) continue;
    el.style.setProperty('--c',n.lost?'#eab063':n.col); el.style.setProperty('--d',(7+5*(n.pop||0)).toFixed(1)+'px'); el.style.setProperty('--h',(.4+.6*n.h).toFixed(2));
    el.style.opacity=dm*Math.min(1,.25+.75*n.k); el.style.transform=`translate(-50%,-50%) translate(${px.toFixed(1)}px,${py.toFixed(1)}px) scale(${sk.toFixed(3)})`; el.classList.toggle('on',n===open||S.sel===n.id); el.classList.toggle('target',drag?.to===n); el.classList.toggle('listed',!!n.side); }
  ctx.globalAlpha=1;
  const dn=$('[data-act=down]'), up=$('[data-act=up]'), cur=current(), line=chatLine(cur); dn.disabled=cur===ROOT&&!line.includes(S.sel); up.disabled=!nextTo(cur,'ArrowUp')&&line.indexOf(S.sel)+1>=line.length; }

/* ----- scroll, click and drag ----- */
const xy=e=>{ const r=area.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; };
function pick(x,y){ let best=null,bd=1e9; for(const n of NODES.values()){ const d=Math.hypot(n.sx-x,n.sy-y); if(!n.hidden&&d<Math.max(12,n.r*n.k+8)&&d<bd){bd=d;best=n} } return best; }
area.addEventListener('wheel',e=>{ if(e.target.closest('.tools')) return; e.preventDefault(); const unit=e.deltaMode?30:1; clearTimeout(snapT);
  if(e.ctrlKey||e.metaKey) return zoomAt(Math.exp(-e.deltaY*unit*.01),...xy(e));
  const ax=Math.abs(e.deltaX), ay=Math.abs(e.deltaY); slide(view.x+(ax<ay*.5?0:e.deltaX)*unit/view.z); move(view.y+(ay<ax*.5?0:e.deltaY)*unit/view.z); if(carry?.moving) cardMove({clientX:carry.cx,clientY:carry.cy}); else snapT=setTimeout(snap,160); },{passive:false});
function cardDown(e,card){ carry={card,id:card.dataset.chat,x:e.clientX,y:e.clientY,pid:e.pointerId,moving:false,to:null,slot:0}; }
function cardMove(e){ const c=carry; if(!c.moving){ if(Math.hypot(e.clientX-c.x,e.clientY-c.y)<5) return; c.moving=true; area.setPointerCapture(c.pid);
    const r=c.card.getBoundingClientRect(); c.ox=(c.x-r.left)/cam.z; c.oy=(c.y-r.top)/cam.z; const g=c.ghost=c.card.cloneNode(true); g.className='c2 ghost'; g.removeAttribute('tabindex'); g.style.cssText=`--c:${c.card.style.getPropertyValue('--c')};--o:${c.card.style.getPropertyValue('--o')}`; $('#boxes').append(g); $('#newSubject').hidden=false; }
  const a=area.getBoundingClientRect(); c.ghost.style.transform=`translate(${e.clientX-a.left-c.ox*cam.z}px,${e.clientY-a.top-c.oy*cam.z}px) scale(${cam.z}) rotate(-1.5deg)`;
  const zr=$('#newSubject').getBoundingClientRect(), zone=e.clientX>zr.left&&e.clientX<zr.right&&e.clientY>zr.top&&e.clientY<zr.bottom; $('#newSubject').classList.toggle('over',zone);
  const wy=(e.clientY-a.top-open.sy)/cam.z, s=zone||Math.abs(e.clientX-a.left-open.sx)>(CW/2+20)*cam.z?null:open.stacks.find(s=>wy>s.sb-s.h-8&&wy<s.sb+8);
  const pk=s?s.peek:PEEK; let up=s?s.sb-CH/2-wy:0; if(s?.gap>0&&up>s.gap*pk) up=Math.max(s.gap*pk,up-(CH-pk));
  c.to=zone?'new':s?s.key:null; c.slot=s?clamp(Math.round(up/pk),0,s.ids.filter(i=>i!==c.id).length):0; }
function cardUp(){ const c=carry; carry=null; $('#newSubject').hidden=true; $('#newSubject').classList.remove('over');
  if(!c.moving){ if(!tap(c.id)) pickChat(c.id); return; } c.ghost.remove(); area.releasePointerCapture?.(c.pid);
  if(c.to==='new'){ const key='s'+Date.now(); moveChat(c.id,key,0); pickChat(c.id); rename(key); return; }
  if(c.to){ moveChat(c.id,c.to,c.slot); pickChat(c.id); return; } render(); }
area.addEventListener('contextmenu',e=>{ if(e.target.closest('.tools,#nameBox')||e.target.isContentEditable) return; e.preventDefault(); const t=e.target.closest('.ptitle'), n=t?NODES.get(t.dataset.node):e.target.closest('.c2')?null:pick(...xy(e)); scrub=drag=null;
  if(n) Folders.menu(n.id,e.clientX,e.clientY); else if(!e.target.closest('.c2')) Folders.blank(e.clientX,e.clientY); });
area.addEventListener('pointerdown',e=>{ if(e.button||e.ctrlKey||e.target.closest('.tools,#nameBox')||e.target.isContentEditable) return; clearTimeout(snapT); const card=e.target.closest('.c2'); if(card) return cardDown(e,card);
  const [x,y]=xy(e), t=e.target.closest('.ptitle'), n=t?NODES.get(t.dataset.node):pick(x,y);
  if(editing&&n&&n!==ROOT){ drag={n,x,y,id:e.pointerId,moved:false,to:null,mine:[...NODES.values()].filter(m=>m===n||under(m,n)).map(m=>[m,m.tx,m.ty])}; return; }
  scrub={x,y,n,vx:view.x,vy:view.y,moved:false,id:e.pointerId}; });
area.addEventListener('pointermove',e=>{ const [x,y]=xy(e); ptr=[x,y];
  if(carry){ carry.cx=e.clientX; carry.cy=e.clientY; return cardMove(e); }
  const g=drag||scrub; if(!g) return; if(!g.moved&&Math.hypot(x-g.x,y-g.y)<4) return;
  if(!g.moved){ g.moved=true; area.setPointerCapture(g.id); cv.classList.add('drag'); if(drag) PAST.push(JSON.stringify(EDITS)); }
  if(scrub){ slide(scrub.vx-(x-scrub.x)/view.z); return move(scrub.vy-(y-scrub.y)/view.z); }
  const n=drag.n; for(const [m,tx,ty] of drag.mine){ m.tx=tx+(x-drag.x)/view.z; m.ty=ty+(y-drag.y)/view.z; }
  const over=[...NODES.values()].find(m=>m!==n&&!m.hidden&&!under(m,n)&&(Math.hypot(m.sx-x,m.sy-y)<22||(r=>x>r.left&&x<r.right&&y>r.top&&y<r.bottom)((b=>{ const a=area.getBoundingClientRect(); return {left:b.left-a.left,right:b.right-a.left,top:b.top-a.top,bottom:b.bottom-a.top}; })(m.el.getBoundingClientRect()))));
  drag.to=over&&over!==n.parent?over:null; });
area.addEventListener('pointerup',()=>{ if(carry) return cardUp(); cv.classList.remove('drag');
  if(drag){ const d=drag; drag=null; if(!d.moved) return clickNode(d.n);
    if(d.to){ EDITS.parent[d.n.id]=d.to.id; toast(`${d.n.name} now sits under ${d.to.name} in the graph. Nothing on your disk moved.`); }
    else { const sibs=order(d.n.parent), now=[...sibs].sort((a,b)=>d.n.side?a.ty-b.ty:a.tx-b.tx); if(now.some((m,i)=>m!==sibs[i])) EDITS.order[d.n.parent.id]=now.map(m=>m.id); else PAST.pop(); }
    S.sel=d.n.id; save(); rebuild(); return render(); }
  const s=scrub; scrub=null; if(s&&!s.moved&&s.n) clickNode(s.n); });
area.addEventListener('pointercancel',()=>{ if(carry){ carry.ghost?.remove(); carry=null; $('#newSubject').hidden=true; } if(drag?.moved) undo(); drag=scrub=null; cv.classList.remove('drag'); render(); });
area.addEventListener('click',e=>{ if(e.detail) return; const t=e.target.closest('.ptitle'); if(t) return clickNode(NODES.get(t.dataset.node)); const card=e.target.closest('.c2'); if(card) pickChat(card.dataset.chat); });
$('#crumbs').addEventListener('click',e=>{ const id=e.target.closest('[data-go]')?.dataset.go, n=NODES.get(id); if(n) clickNode(n); });
function clickNode(n){ if(editing){ S.sel=n.id; return render(); } n===ROOT?home():openNode(n,'click'); }
area.addEventListener('dblclick',e=>{ const t=e.target.closest('.ptitle'); if(t&&editing) return startName(NODES.get(t.dataset.node)); const name=e.target.closest('.sname'); if(name) return rename(name.dataset.subject); });
area.addEventListener('keydown',e=>{ const name=e.target.closest?.('.sname'); if(name&&name.isContentEditable){ if(e.key==='Enter'||e.key==='Escape'){ e.preventDefault(); renamed(name,e.key==='Escape'); } e.stopPropagation(); return; }
  const card=e.target.closest?.('.c2'); if(!card) return; const id=card.dataset.chat;
  if(e.altKey&&e.key.startsWith('Arrow')){ e.preventDefault(); e.stopPropagation(); return nudge(id,{ArrowUp:1,ArrowDown:-1}[e.key]||0,{ArrowLeft:-1,ArrowRight:1}[e.key]||0); }
  if(e.key==='Enter'){ e.preventDefault(); e.stopPropagation(); resume(id); } });
area.addEventListener('focusout',e=>{ if(e.target.closest?.('.sname')) renamed(e.target); });
new ResizeObserver(()=>{ const r=area.getBoundingClientRect(); if(!r.width) return; const d=devicePixelRatio||1, shift=view.z?(r.width-W)/2/view.z:0; view.x+=shift; cam.x+=shift; W=r.width;H=r.height; cv.width=W*d;cv.height=H*d; ctx.setTransform(d,0,0,d,0,0);
  if(!view.z){ open=NODE_OF[projects[0]?.chats[0].id]||null; S.sel=(open||ROOT).id; view.z=clamp(Math.max(startZ(),MINCARD),.2,maxZ); render(); for(const n of NODES.values()){ n.x=n.tx; n.y=n.ty; } if(!open) return anchor(ROOT,W/2,H-110,startZ()); const r=rest(open); anchor(open,r.x,r.y); }
  else { layout(); if(open&&!editing){ const r=rest(open); anchor(open,r.x,r.y); } } }).observe(area);

/* ---------- Desk: the grid view is a desktop of shortcuts and filter blocks on a strict grid ---------- */
const GAP=10, HEADH=22, MAXH=8, MINC=4, MAXC=10, rowH=()=>look.density==='compact'?82:92;
const ALL=projects.flatMap(p=>p.chats), STARS=store.get('stars',{}), PASTD=[];
const tail=f=>f.split('/').pop().trim(), newId=()=>'i'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const projectFor=ref=>ref.startsWith('P:')?projects.find(p=>'P:'+p.name===ref):null;
const inFolder=(c,ref)=>c.f===ref.slice(2)||c.f.startsWith(ref.slice(2)+'/');
/* whatever a shortcut points at: a chat, a project or a real folder */
function thing(ref){ if(!ref) return null;
  if(C[ref]) return {kind:'chat',ref,name:C[ref].t,chats:[C[ref]]};
  const p=projectFor(ref); if(p) return {kind:'project',ref,name:p.name,chats:p.chats};
  if(ref.startsWith('d:')){ const chats=ALL.filter(c=>inFolder(c,ref)).sort((a,b)=>a.d-b.d); if(chats.length||isAdded(ref.slice(2))) return {kind:'folder',ref,name:tail(ref),chats}; }
  if(ref.startsWith('g:')){ const g=ref.slice(2), chats=ALL.filter(c=>!g||P[c.pid].group===g); if(chats.length) return {kind:'space',ref,name:g||'All work',chats}; }
  return null; }

/* ----- filters: every choice in one section widens it, every section used narrows the result ----- */
const MODELS=[...new Set(ALL.map(c=>nice(c.m)))].filter(m=>m!=='Unknown').sort();
const FIELDS=[
  {k:'state',label:'Needs you',multi:true,hint:'Read from how each chat was left. It updates while the app is open.',opts:[['approval','Needs approval'],['question','Asked you a question'],['cut','Never got an answer'],['done','Finished'],['open','Open in a terminal']]},
  {k:'when',label:'Last used',opts:[['','Any time'],['today','Today'],['week','Last 7 days'],['month','Last 30 days'],['quiet','Quiet for 30 days']]},
  {k:'born',label:'Started',opts:[['','Any time'],['week','Last 7 days'],['month','Last 30 days']]},
  {k:'does',label:'What happened in it',multi:true,opts:[['e','Changed files'],['r','Ran commands'],['w','Searched the web'],['a','Used helper agents'],['talk','Only talked']]},
  {k:'model',label:'Model',multi:true,opts:[['claude','Any Claude'],['router','Any OpenRouter'],['local','Any local model'],...MODELS.map(m=>[m,m])]},
  {k:'size',label:'Length',multi:true,opts:[['s','Short, under 30 messages'],['m','30 to 200'],['l','Long, 200 or more']]},
  {k:'flags',label:'Also',multi:true,opts:[['star','Starred'],['missing','Folder not found']]},
  {k:'sort',label:'Order by',opts:[['recent','Last used'],['used','Most used'],['long','Longest'],['old','Least recently used'],['name','Name']]}];
const TEST={
  state:(c,v)=>v==='open'?!!c.live:c.live==='busy'?false:v==='approval'?c.end==='approval'||c.live==='waiting':c.end===v,
  when:(c,v)=>v==='today'?c.d<1:v==='week'?c.d<7:v==='month'?c.d<30:c.d>=30,
  born:(c,v)=>c.born<(v==='week'?7:30),
  does:(c,v)=>v==='talk'?!/[er]/.test(c.does):c.does.includes(v),
  model:(c,v)=>v==='claude'||v==='router'||v==='local'?family(c.m)===v:nice(c.m)===v,
  size:(c,v)=>v==='s'?c.n<30:v==='m'?c.n>=30&&c.n<200:c.n>=200,
  flags:(c,v)=>v==='star'?!!(STARS[c.id]||STARS['d:'+c.f]||STARS['P:'+P[c.pid].name]):!!c.x};
const SORTS={recent:(a,b)=>a.d-b.d,used:(a,b)=>b.days-a.days||b.asks-a.asks||a.d-b.d,long:(a,b)=>b.n-a.n,old:(a,b)=>b.d-a.d,name:(a,b)=>a.t.localeCompare(b.t)};
const QUICK=[['Most recent',{sort:'recent'}],['Most used',{sort:'used'}],['Waiting for you',{state:['approval','question'],when:'month'}],['Open right now',{state:['open']}],['Used today',{when:'today'}],['Starred',{flags:['star']}],['Gone quiet',{when:'quiet'}],['Longest',{sort:'long'}]];
function passes(c,f,skip){
  if(f.hidden?.includes(c.id)||(f.what==='folders'&&f.hidden?.includes('d:'+c.f))) return false;
  if(skip!=='where'&&f.where?.length){ const hit=f.where.some(r=>r.startsWith('P:')?'P:'+P[c.pid].name===r:inFolder(c,r)); if(hit===!!f.not) return false; }
  for(const F of FIELDS){ if(F.k===skip||F.k==='sort') continue; const v=f[F.k]; if(!v||!v.length) continue; if(![].concat(v).some(x=>TEST[F.k](c,x))) return false; }
  if(f.words&&!f.words.toLowerCase().split(/\s+/).every(w=>(c.t+' '+c.f).toLowerCase().includes(w))) return false;
  return true; }
function query(f){
  const sort=f.sort||'recent', found=ALL.filter(c=>passes(c,f)).sort(SORTS[sort]);
  if(f.what!=='folders') return found.map(c=>({kind:'chat',ref:c.id,name:c.t,chats:[c]}));
  const groups=new Map(); for(const c of found){ const k='d:'+c.f; if(!groups.has(k)) groups.set(k,{kind:'folder',ref:k,name:tail(k),chats:[]}); groups.get(k).chats.push(c); }
  const sum=(g,k)=>g.chats.reduce((a,c)=>a+c[k],0), last=g=>Math.min(...g.chats.map(c=>c.d));
  const by={recent:(a,b)=>last(a)-last(b),old:(a,b)=>last(b)-last(a),used:(a,b)=>sum(b,'days')-sum(a,'days'),long:(a,b)=>sum(b,'n')-sum(a,'n'),name:(a,b)=>a.name.localeCompare(b.name)}[sort];
  return [...groups.values()].sort(by); }
const optName=(k,v)=>FIELDS.find(F=>F.k===k).opts.find(o=>o[0]===v)?.[1]||v;
function autoName(f){ if(!f) return 'New filter block';
  const st=f.state||[], names=(f.where||[]).map(r=>r.startsWith('P:')?r.slice(2):tail(r));
  const lead=st.includes('approval')&&st.includes('question')?'Waiting for you':st.length?st.map(v=>optName('state',v)).join(' or '):f.flags?.length?f.flags.map(v=>optName('flags',v)).join(' or ')
    :f.when?({today:'Used today',week:'Used this week',month:'Used this month',quiet:'Gone quiet'})[f.when]:f.born?'Recently started':f.words?`“${f.words}”`
    :{recent:'Most recent',used:'Most used',long:'Longest',old:'Least recently used',name:'A to Z'}[f.sort||'recent'];
  return lead+(f.what==='folders'?' folders':'')+(names.length?(f.not?' outside ':' in ')+names[0]+(names.length>1?` and ${names.length-1} more`:''):''); }

/* ----- the grid ----- */
let desk=null, arranging=false;
const isBlock=i=>i.kind==='block'||i.kind==='links';
const overlap=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
function freeSpot(items,w,h,cols=desk.cols){ for(let y=0;;y++) for(let x=0;x+w<=cols;x++){ const r={x,y,w,h}; if(!items.some(o=>overlap(o,r))) return r; } }
/* the one you moved stays put; anything it lands on slides down */
function settle(items,first){ const done=[first]; for(const it of items.filter(i=>i!==first).sort((a,b)=>a.y-b.y||a.x-b.x)){ while(done.some(o=>overlap(o,it))) it.y++; done.push(it); } }
function plan(it,x,y,w=it.w,h=it.h){ const spot={x,y,w,h}; return !isBlock(it)&&desk.items.some(o=>o!==it&&isBlock(o)&&overlap(o,spot))?null:spot; }
function deskApply(it,spot){ const under=desk.items.filter(o=>o!==it&&overlap(o,spot)), o=under[0];
  if(under.length===1&&o.w===it.w&&o.h===it.h&&spot.w===it.w&&spot.h===it.h&&o.x===spot.x&&o.y===spot.y){ o.x=it.x; o.y=it.y; return Object.assign(it,spot); }
  Object.assign(it,spot); settle(desk.items,it); }
function starter(cols){
  const wide=cols>=6, items=[{id:'b1',kind:'block',x:0,y:0,w:4,h:2,f:{what:'chats',sort:'recent'}},{id:'b2',kind:'block',x:wide?4:0,y:wide?0:2,w:2,h:2,f:{what:'chats',sort:'recent',state:['approval','question'],when:'month'}}];
  [...projects].sort((a,b)=>a.d-b.d).forEach((p,i)=>items.push({id:'s'+i,kind:'project',ref:'P:'+p.name,...freeSpot(items,1,1,cols)}));
  return {cols,items}; }
function ensureDesk(){ if(desk) return; const saved=store.get('desk',null);
  desk=saved?.items?saved:starter(clamp(Math.floor(($('main').clientWidth-44+GAP)/(170+GAP)),MINC,8));
  desk.items=desk.items.filter(i=>isBlock(i)||thing(i.ref)); store.set('desk',desk); }
function deskChange(fn){ PASTD.push(JSON.stringify(desk)); if(PASTD.length>60) PASTD.shift(); fn(); store.set('desk',desk); if(S.view==='grid') drawGrid(); }
/* when editing ends: filter blocks stay put, shortcuts move up into the gaps and hop over them.
   A block with no filters chosen is invisible outside editing, so it goes to the end instead of leaving a hole. */
function fillGaps(){
  const before=JSON.stringify(desk), placed=desk.items.filter(i=>i.kind==='links'||(i.kind==='block'&&i.f));
  const rest=desk.items.filter(i=>!placed.includes(i)).sort((a,b)=>isBlock(a)-isBlock(b)||a.y-b.y||a.x-b.x);
  for(const it of rest){ Object.assign(it,freeSpot(placed,it.w,it.h)); placed.push(it); }
  if(JSON.stringify(desk)!==before){ PASTD.push(before); store.set('desk',desk); } }
function deskEdit(on){ if(!on&&arranging) fillGaps(); arranging=on; $('#ctx').hidden=true; drawGrid(); $('#grid [data-desk=edit]').focus({preventScroll:true}); }
function deskUndo(){ const last=PASTD.pop(); if(!last) return; desk=JSON.parse(last); store.set('desk',desk); drawGrid(); }

/* ----- drawing ----- */
const BADGE={waiting:'Waiting now',busy:'Working now',approval:'Needs approval',question:'Asked you'};
const badge=c=>c.live==='waiting'||c.live==='busy'?c.live:c.d<30&&BADGE[c.end]?c.end:'';
const needsYou=c=>c.live==='waiting'||(c.live!=='busy'&&c.d<30&&(c.end==='approval'||c.end==='question'));
const deskDim=t=>!!(S.space&&!t.chats.some(c=>P[c.pid].group===S.space))||!!(S.q&&!(hit(t.name)||t.chats.some(c=>hit(c.t)||hit(tail(c.f)))));
const at=it=>`grid-column:${it.x+1}/span ${it.w};grid-row:${it.y+1}/span ${it.h}${it.tag?';--tag:'+it.tag:''}`;
const FUNNEL='<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 2h10L7.2 6.6V11L4.8 9.5V6.6z"/></svg>';
function tile(t,{cls='',attr='',name='',dim=false}={}){
  const c=t.chats[0], chat=t.kind==='chat', title=name||t.name, b=chat?badge(c):'', n=chat?0:t.chats.filter(needsYou).length;
  return `<div class="tile ${chat?'chat':'folder'} ${cls} ${dim?'dim':''}" tabindex="0" ${attr} aria-label="${esc(title)}, ${t.kind}"><span class="tt">${lamp(t.chats)}<b>${lit(title)}</b>${STARS[t.ref]?'<i class="star" title="Starred">★</i>':''}</span>${chat?'':`<span class="tn">${plural(t.chats.length,'chat')}</span>`}<span class="tm">${chat&&!b?`<span class="clip">${esc(tail(c.f))}</span><span class="age">${shortAgo(c.d)}</span>`:`<span class="clip">${c?shortAgo(c.d):'No chats yet'}</span>`}${b?`<em class="st ${b}">${BADGE[b]}</em>`:n?`<em class="st approval">${n} waiting</em>`:''}</span>${arranging&&!cls.includes('mini')?`<button type="button" class="x" data-desk="remove" aria-label="Remove ${esc(title)} from the desktop">×</button>`:''}</div>`; }
function blockHTML(it){
  if(it.kind==='links') return Shortcuts.html(it);
  if(!it.f&&!arranging) return ''; /* a block with nothing chosen only shows while editing */
  const found=it.f&&query(it.f), cap=it.w*it.h, rows=Math.floor((it.h*rowH()-HEADH)/it.h), title=it.name||autoName(it.f);
  const body=!found?`<div class="empty"><button type="button" class="primary" data-desk="filters">Add filters</button></div>`
    :!found.length?'<div class="empty"><span class="soft small">Nothing matches right now</span></div>'
    :`<div class="fbody" style="grid-template-columns:repeat(${it.w},minmax(0,1fr));grid-auto-rows:${rows}px">${found.map(t=>tile(t,{cls:'mini'+(it.h===1?' short':''),attr:`data-ref="${esc(t.ref)}"`,dim:deskDim(t)})).join('')}</div>`;
  const tools=arranging?`${found&&it.w>1?`<span class="soft small num">${found.length}</span>`:''}<button type="button" data-desk="filters" aria-label="Filters for ${esc(title)}">${FUNNEL}<span>Filters</span></button><button type="button" data-desk="menu" aria-label="Block options">⋯</button><button type="button" data-desk="remove" aria-label="Delete block ${esc(title)}">×</button>`:'';
  return `<section class="fb ${it.w<2?'narrow':''}" data-item="${it.id}" ${arranging?'tabindex="0"':''} aria-label="Filter block ${esc(title)}, ${it.w} by ${it.h}" style="${at(it)}"><header><b class="clip">${esc(title)}</b>${tools}</header>${body}${arranging?'<i class="rs" title="Drag to resize"></i>':''}</section>`; }
const focusKey=el=>[el.closest('[data-item]')?.dataset.item,el.closest('.mini')?.dataset.ref||el.closest('.lk')?.dataset.link];
function drawGrid(){
  ensureDesk();
  const el=$('#grid'), tops={}; el.querySelectorAll('.fbody').forEach(b=>tops[b.parentElement.dataset.item]=b.scrollTop);
  const had=el.contains(document.activeElement)&&document.activeElement.closest('[data-item]')?focusKey(document.activeElement):null;
  const rows=Math.max(1,...desk.items.map(i=>i.y+i.h))+(arranging?2:0);
  const bar=arranging?`<button type="button" class="primary" data-desk="addblock">Add filter block</button><button type="button" class="primary" data-desk="addlinks">Add shortcuts block</button><button type="button" class="plain" data-desk="add">Pin chat or folder</button>
    <select data-desk="arrange" aria-label="Arrange shortcuts"><option value="">Arrange</option><option value="recent">Shortcuts by last used</option><option value="name">Shortcuts by name</option><option value="gaps">Close the gaps</option></select>
    <span class="bar colstep"><button type="button" data-desk="fewer" aria-label="Fewer columns">−</button><span>${desk.cols} columns</span><button type="button" data-desk="morec" aria-label="More columns">+</button></span>
    <button type="button" class="plain" data-desk="undo" ${PASTD.length?'':'disabled'}>Undo</button><button type="button" class="plain" data-desk="reset">Reset</button>`:'';
  el.innerHTML=`<div class="pad"><div class="deskbar"><h1 class="grow">${esc(S.space||'Desktop')}</h1>${bar}<button type="button" class="plain" data-desk="edit" aria-pressed="${arranging}">${arranging?'Done':'Edit'}</button>${arranging?'':'<button type="button" class="plain" data-act="realfolder">Add folder</button>'}</div>
    ${arranging?'<p class="soft small hint">Drag to move. Drag a block’s corner to resize.</p>':''}${desk.items.length||arranging?'':'<p class="soft">Nothing here yet. Press Edit to add shortcuts or filter blocks.</p>'}
    <div class="desk ${arranging?'arranging':''}" style="--cols:${desk.cols};grid-auto-rows:${rowH()}px;grid-template-rows:repeat(${rows},${rowH()}px)">${desk.items.map(it=>{ if(isBlock(it)) return blockHTML(it); const t=thing(it.ref); return tile(t,{attr:`data-item="${it.id}" style="${at(it)}"`,name:it.name,dim:deskDim(t)}); }).join('')}</div></div>`;
  el.querySelectorAll('.fbody').forEach(b=>b.scrollTop=tops[b.parentElement.dataset.item]||0);
  if(had) [...el.querySelectorAll('[data-item],.mini,.lk')].find(n=>String(focusKey(n))===String(had))?.focus({preventScroll:true}); }

/* ----- what you can do with things ----- */
function openThing(ref,now){ const t=thing(ref); if(!t) return; if(t.kind==='chat') return now?resume(ref):void tap(ref); popRef=ref; $('#popQ').value=''; paintPop(); $('#dlgChats').showModal(); $('#popGrid').scrollTop=0; }
let popRef=null;
function paintPop(){ const t=thing(popRef); if(!t) return; const q=$('#popQ').value.trim().toLowerCase(), list=t.chats.filter(c=>!q||c.t.toLowerCase().includes(q)).sort((a,b)=>a.d-b.d);
  $('#popProject').hidden=$('#popNew').hidden=t.kind==='space'; if(!t.chats.length) $('#popProject').hidden=true;
  $('#popTitle').textContent=t.name; $('#popCount').textContent=plural(list.length,'chat')+'. Click one to open it.';
  $('#popGrid').innerHTML=list.map(c=>tile(thing(c.id),{attr:`data-pop="${esc(c.id)}"`})).join('')||`<p class="soft">${t.chats.length?'No chats match.':'No chats here yet. Press New chat to start one.'}</p>`; }
$('#popQ').addEventListener('input',paintPop);
/* opening from the chat list: one click or two both land, and the second click of a double cannot hit the page behind */
let popOpenedAt = 0;
$('#dlgChats').addEventListener('pointerup', e => { const el = e.target.closest('[data-pop]'); if (!el) return;
  const id = el.dataset.pop; if (!id || Date.now() - popOpenedAt < 400) return;
  popOpenedAt = Date.now(); resume(id); }, true);
$('#popGrid').addEventListener('keydown',e=>{ const id=e.target.closest('[data-pop]')?.dataset.pop; if(id&&e.key==='Enter'){ e.preventDefault(); $('#dlgChats').close(); resume(id); } });
$('#popGrid').addEventListener('contextmenu',e=>{ const id=e.target.closest('[data-pop]')?.dataset.pop; if(id){ e.preventDefault(); $('#dlgChats').close(); resume(id); } });
$('#popNew').addEventListener('click',()=>{ $('#dlgChats').close(); deskNewChat(popRef); });
$('#popProject').addEventListener('click',()=>{ $('#dlgChats').close(); const t=thing(popRef); S.sel=t.kind==='project'?projectFor(popRef).id:popRef; setView('project'); $('#project').scrollTop=0; });
const selFor=ref=>projectFor(ref)?.id||ref;
function folderProject(id){ if(!id?.startsWith('d:')) return null; const t=thing(id); if(!t?.chats.length) return null; const n={}; t.chats.forEach(c=>n[c.m]=(n[c.m]||0)+1);
  return {id:'dir:'+id,name:t.name,about:'Folder',chats:t.chats,folders:[...new Set(t.chats.map(c=>c.f))],model:nice(Object.entries(n).sort((a,b)=>b[1]-a[1])[0][0]),d:t.chats[0].d}; }
function deskDetails(ref){ S.sel=S.peek=selFor(ref); render(); }
function deskNewChat(ref){ S.sel=selFor(ref); openNew(); }
function deskToGraph(ref){ const p=projectFor(ref); S.view='graph'; render();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{ if(C[ref]) showInGraph(ref,true); else openNode(NODES.get(p?'d:'+p.home:ref)||NODE_OF[thing(ref).chats[0]?.id]||ROOT,'jump'); })); }
function deskStar(ref){ STARS[ref]?delete STARS[ref]:STARS[ref]=1; store.set('stars',STARS); if(S.view==='grid') drawGrid(); }
function deskPin(ref){ ensureDesk(); const t=thing(ref); if(!t) return; if(desk.items.some(i=>i.ref===ref)) return toast(`${t.name} is already on your desktop.`);
  deskChange(()=>desk.items.push({id:newId(),kind:t.kind,ref,...freeSpot(desk.items,1,1)})); toast(`Added ${t.name} to your desktop.`); }
function deskRemove(it){ deskChange(()=>{ desk.items=desk.items.filter(i=>i.id!==it.id); }); toast(isBlock(it)?'Block deleted. Undo brings it back.':'Removed from the desktop. Nothing on your disk changed.'); }
function deskAddBlock(){ const id=newId(); deskChange(()=>desk.items.push({id,kind:'block',f:null,...freeSpot(desk.items,2,2)}));
  const el=[...document.querySelectorAll('.fb')].find(n=>n.dataset.item===id); el.scrollIntoView({block:'nearest'}); el.querySelector('.empty button').focus(); }
function deskArrange(how){ deskChange(()=>{
  if(how==='gaps'){ const placed=[]; for(const it of [...desk.items].sort((a,b)=>a.y-b.y||a.x-b.x)){ Object.assign(it,freeSpot(placed,it.w,it.h)); placed.push(it); } return; }
  const list=desk.items.filter(i=>!isBlock(i)), slots=[...list].sort((a,b)=>a.y-b.y||a.x-b.x).map(i=>({x:i.x,y:i.y}));
  const by=how==='name'?(a,b)=>(a.name||thing(a.ref).name).localeCompare(b.name||thing(b.ref).name):(a,b)=>(thing(a.ref).chats[0]?.d??999)-(thing(b.ref).chats[0]?.d??999);
  [...list].sort(by).forEach((it,i)=>Object.assign(it,slots[i])); }); }
function deskColumns(d){ const n=clamp(desk.cols+d,MINC,MAXC); if(n===desk.cols) return;
  deskChange(()=>{ desk.cols=n; const placed=[]; for(const it of [...desk.items].sort((a,b)=>a.y-b.y||a.x-b.x)){ it.w=Math.min(it.w,n); it.x=Math.min(it.x,n-it.w); while(placed.some(o=>overlap(o,it))) it.y++; placed.push(it); }
    desk.items.filter(i=>i.kind==='links').forEach(i=>{ i.h=Shortcuts.height(i); settle(desk.items,i); }); }); }

/* ----- menu, naming ----- */
const TAGS=[['','No colour'],['#a584ff','Violet'],['#4f9dff','Blue'],['#45d0bd','Teal'],['#eab063','Amber'],['#ff7a9c','Rose']];
let nameDone=null;
function askName(value,done,title='Rename',go='Save'){ nameDone=done; $('#nameTitle').textContent=title; $('#dlgName [value=go]').textContent=go; const i=$('#nameIn'); i.value=value; $('#dlgName').showModal();
  if(go==='Save') i.select(); else { i.focus(); i.setSelectionRange(value.length,value.length); } } /* a fork's name is there to be added to */
$('#dlgName').addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.matches('input')){ e.preventDefault(); $('#dlgName').close('go'); } });
$('#dlgName').addEventListener('close',()=>{ const v=$('#nameIn').value.trim(); if($('#dlgName').returnValue==='go'&&v) nameDone(v); $('#dlgName').returnValue=''; });
function popMenu(list,x,y,extra='',item=null){
  const m=$('#ctx'); m.innerHTML=list.map(([n],i)=>n==='-'?'<hr>':`<button type="button" role="menuitem" data-m="${i}">${n}</button>`).join('')+extra;
  m.run=list; m.item=item; m.hidden=false; m.style.left=Math.max(8,Math.min(x,innerWidth-m.offsetWidth-8))+'px'; m.style.top=Math.max(8,Math.min(y,innerHeight-m.offsetHeight-8))+'px'; m.querySelector('button').focus(); }
function deskMenu(target,x,y){
  const mini=target.closest('.mini'), host=target.closest('[data-item]'); if(!host) return;
  const it=desk.items.find(i=>i.id===host.dataset.item), ref=mini?mini.dataset.ref:it.ref, t=thing(ref), list=[];
  if(it.kind==='links') list.push(...Shortcuts.menu(it,target.closest('[data-link]')?.dataset.link));
  else if(t){ if(t.kind==='chat') list.push(['Open here',()=>resume(ref)],['Open in iTerm',()=>resume(ref,{where:'iterm'})],['Commands Claude ran',()=>App.commandsFor(C[ref].sid)]); else list.push(['Show chats',()=>openThing(ref)],['New chat here',()=>deskNewChat(ref)]);
    if(t.kind!=='chat') list.push(['Show details',()=>deskDetails(ref)]); if(t.kind==='chat') list.push([isPinned(ref)?'Unpin from sidebar':'Pin to sidebar',()=>pinToggle(ref)]); list.push(['Show in graph',()=>deskToGraph(ref)],[STARS[ref]?'Remove star':'Add star',()=>deskStar(ref)]);
    if(mini) list.push(['Pin to desktop',()=>deskPin(ref)],['Hide from this block',()=>deskChange(()=>{ it.f.hidden=[...(it.f.hidden||[]),ref]; })]);
    else list.push(['Rename shortcut',()=>askName(it.name||t.name,v=>deskChange(()=>{ it.name=v; }))],['Remove from desktop',()=>deskRemove(it)]); }
  else list.push(['Edit filters',()=>openFilters(it)],['Rename block',()=>askName(it.name||autoName(it.f),v=>deskChange(()=>{ it.name=v; }))],
    ['Duplicate block',()=>deskChange(()=>desk.items.push({...JSON.parse(JSON.stringify(it)),id:newId(),...freeSpot(desk.items,it.w,it.h)}))],['Delete block',()=>deskRemove(it)]);
  if(!arranging&&it.kind!=='links'){ for(let i=list.length;i--;) if(!t||/^(Rename|Remove from|Hide from)/.test(list[i][0])) list.splice(i,1); }
  if(t&&(t.kind==='folder'||t.kind==='project')&&it.kind!=='links') list.push(['-'],...Folders.items(ref));
  if(!list.length) return;
  popMenu(list,x,y,mini||!arranging?'':`<div class="sw" role="group" aria-label="Colour">${TAGS.map(([v,n])=>`<button type="button" data-tag="${v}" style="--c:${v||'transparent'}" aria-label="${n}" title="${n}"></button>`).join('')}</div>`,it.id); }
$('#ctx').addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b) return; const m=$('#ctx'); m.hidden=true;
  if(b.dataset.tag!==undefined) return deskChange(()=>{ desk.items.find(i=>i.id===m.item).tag=b.dataset.tag; }); m.run[+b.dataset.m][1](); });
document.addEventListener('pointerdown',e=>{ if(!e.target.closest('#ctx')) $('#ctx').hidden=true; },true);
document.addEventListener('keydown',e=>{ if(e.key!=='Escape') return; const menu=!$('#ctx').hidden; $('#ctx').hidden=true; if(pull) return deskDrop(false); if(!menu&&arranging&&S.view==='grid'&&!document.querySelector('dialog[open]')) deskEdit(false); });
$('#grid').addEventListener('scroll',()=>{ $('#ctx').hidden=true; });

/* ----- add a shortcut ----- */
function paintAdd(){ const q=$('#addQ').value.trim().toLowerCase(), has=new Set(desk.items.map(i=>i.ref)), ok=s=>!q||s.toLowerCase().includes(q);
  const row=(ref,name,meta)=>`<button type="button" data-add="${esc(ref)}" ${has.has(ref)?'disabled':''}><span class="clip">${esc(name)}</span><span class="soft small clip">${has.has(ref)?'On desktop':esc(meta)}</span></button>`;
  const groups=[['Projects',projects.filter(p=>ok(p.name)).map(p=>row('P:'+p.name,p.name,plural(p.chats.length,'chat')))],
    ['Folders',REAL.filter(n=>n!==ROOT&&ok(n.name0)&&thing(n.id)).map(n=>row(n.id,n.name0,n.path.replace('~/Documents/','')))],
    [q?'Chats':'Recent chats',[...ALL].sort(SORTS.recent).filter(c=>ok(c.t)).slice(0,30).map(c=>row(c.id,c.t,tail(c.f)+', '+shortAgo(c.d)))]];
  $('#addList').innerHTML=groups.filter(g=>g[1].length).map(([h,r])=>`<h3>${h}</h3>${r.join('')}`).join('')||'<p class="soft small">Nothing with that name</p>'; }
$('#addQ').addEventListener('input',paintAdd);
$('#dlgAdd').addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.matches('input')){ e.preventDefault(); $('#addList button:not(:disabled)')?.click(); } });
$('#addList').addEventListener('click',e=>{ const ref=e.target.closest('[data-add]')?.dataset.add; if(!ref) return; const top=$('#addList').scrollTop; deskPin(ref); paintAdd(); $('#addList').scrollTop=top; });

/* ----- the filter pop-up ----- */
let editBlock=null, draft=null;
function openFilters(it){ editBlock=it.id; draft=JSON.parse(JSON.stringify(it.f||{what:'chats',sort:'recent'})); $('#fName').value=it.name||''; $('#fFind').value=''; $('#fWords').value=draft.words||''; $('#fMore').open=(draft.where||[]).some(r=>r.startsWith('d:')); $('#dlgFilter').showModal(); paintFilters(); $('#fBody').scrollTop=0; }
const conditions=f=>{ const o={}; for(const F of FIELDS) if(F.k!=='sort'&&f[F.k]?.length) o[F.k]=[].concat(f[F.k]).sort(); if(f.words) o.words=f.words; o.sort=f.sort||'recent'; return JSON.stringify(o); };
function chips(F,base){ return F.opts.map(([v,name])=>{ const on=F.multi?(draft[F.k]||[]).includes(v):(draft[F.k]||(F.k==='sort'?'recent':''))===v, n=F.k==='sort'||v===''?null:base.filter(c=>TEST[F.k](c,v)).length;
  return `<button type="button" class="chip" data-f="${F.k}" data-v="${esc(v)}" aria-pressed="${on}" ${n===0&&!on?'disabled':''}>${esc(name)}${n===null?'':`<i>${n}</i>`}</button>`; }).join(''); }
function paintTree(base){ const find=$('#fFind').value.trim().toLowerCase(), rows=[];
  (function walk(n,lv){ for(const k of REAL.filter(k=>k.real===n).sort((a,b)=>a.name0.localeCompare(b.name0))){ if(!ALL.some(c=>inFolder(c,k.id))) continue; rows.push([k,lv]); walk(k,lv+1); } })(ROOT,0);
  $('#fTree').innerHTML=rows.filter(([n])=>!find||n.name0.toLowerCase().includes(find)).map(([n,lv])=>`<label style="--lv:${find?0:lv}"><input type="checkbox" data-where="${esc(n.id)}" ${(draft.where||[]).includes(n.id)?'checked':''}><span class="clip">${esc(n.name0)}${find&&n.real!==ROOT?`<span class="soft">, in ${esc(n.real.name0)}</span>`:''}</span><i>${base.filter(c=>inFolder(c,n.id)).length}</i></label>`).join('')||'<p class="soft small">No folder with that name</p>'; }
function paintLive(){ const found=query(draft), it=desk.items.find(i=>i.id===editBlock), cap=it.w*it.h, noun=draft.what==='folders'?'folder':'chat';
  $('#fLive').innerHTML=`<p class="big num">${found.length}</p><p>${found.length===1?noun+' matches':noun+'s match'}</p><p class="soft small">${found.length>cap?`This block is ${it.w} by ${it.h}, so it shows ${cap} at a time and scrolls for the rest.`:found.length?`All of them fit in this ${it.w} by ${it.h} block.`:'Nothing matches. Take a choice away.'}</p><ul>${found.slice(0,12).map(t=>`<li>${lamp(t.chats[0])}<span class="clip">${esc(t.name)}</span><span class="soft">${shortAgo(t.chats[0].d)}</span></li>`).join('')}</ul>${draft.hidden?.length?`<button type="button" class="plain small" data-f="unhide" data-v="">Show ${draft.hidden.length} hidden again</button>`:''}`;
  $('#fName').placeholder=autoName(draft); }
function paintFilters(){
  const a=document.activeElement, key=a?.closest?.('#dlgFilter')?[a.dataset.f,a.dataset.v,a.dataset.where]:null;
  const seg=(k,list,now)=>list.map(([v,n])=>`<button type="button" data-f="${k}" data-v="${v}" aria-pressed="${now===v}">${n}</button>`).join('');
  $('#fQuick').innerHTML=QUICK.map(([n,q],i)=>`<button type="button" class="chip" data-f="quick" data-v="${i}" aria-pressed="${conditions(draft)===conditions(q)}">${n}</button>`).join('');
  $('#fWhat').innerHTML=seg('what',[['chats','Chats'],['folders','Folders']],draft.what||'chats');
  $('#fMode').innerHTML=seg('not',[['','Only these'],['1','All except these']],draft.not?'1':'');
  const base=ALL.filter(c=>passes(c,draft,'where'));
  $('#fProjects').innerHTML=[...projects].sort((a,b)=>a.name.localeCompare(b.name)).map(p=>{ const ref='P:'+p.name, on=(draft.where||[]).includes(ref), n=base.filter(c=>c.pid===p.id).length; return `<button type="button" class="chip" data-f="where" data-v="${esc(ref)}" aria-pressed="${on}" ${!n&&!on?'disabled':''}>${esc(p.name)}<i>${n}</i></button>`; }).join('');
  paintTree(base);
  $('#fFields').innerHTML=FIELDS.filter(F=>F.k!=='sort').map(F=>`<fieldset><legend>${F.label}</legend><div class="chips">${chips(F,ALL.filter(c=>passes(c,draft,F.k)))}</div>${F.hint?`<p class="soft small">${F.hint}</p>`:''}</fieldset>`).join('');
  $('#fSort').innerHTML=chips(FIELDS.at(-1),ALL);
  paintLive();
  if(key&&(key[0]||key[2])) [...$('#dlgFilter').querySelectorAll('[data-f],[data-where]')].find(b=>b.dataset.f===key[0]&&b.dataset.v===key[1]&&b.dataset.where===key[2])?.focus({preventScroll:true}); }
$('#dlgFilter').addEventListener('click',e=>{ const b=e.target.closest('[data-f]'); if(!b) return; const {f:k,v}=b.dataset;
  if(k==='clear'){ draft={what:'chats',sort:'recent'}; $('#fWords').value=''; }
  else if(k==='quick'){ draft={what:draft.what,where:draft.where,not:draft.not,hidden:draft.hidden,sort:'recent',...JSON.parse(JSON.stringify(QUICK[v][1]))}; $('#fWords').value=''; }
  else if(k==='what') draft.what=v; else if(k==='not') draft.not=!!v; else if(k==='unhide') draft.hidden=[];
  else if(k==='where'||FIELDS.find(F=>F.k===k).multi){ const set=new Set(draft[k]||[]); set.has(v)?set.delete(v):set.add(v); draft[k]=[...set]; }
  else draft[k]=v;
  paintFilters(); });
$('#dlgFilter').addEventListener('change',e=>{ const ref=e.target.dataset.where; if(!ref) return; const set=new Set(draft.where||[]); e.target.checked?set.add(ref):set.delete(ref); draft.where=[...set]; paintFilters(); });
$('#fFind').addEventListener('input',()=>paintTree(ALL.filter(c=>passes(c,draft,'where'))));
$('#fWords').addEventListener('input',e=>{ draft.words=e.target.value.trim(); paintFilters(); });
$('#dlgFilter').addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.matches('input')){ e.preventDefault(); if(e.target.id==='fName') $('#dlgFilter').close('go'); } });
$('#dlgFilter').addEventListener('close',()=>{ if($('#dlgFilter').returnValue==='go'&&editBlock) deskChange(()=>{ const it=desk.items.find(i=>i.id===editBlock); it.f=draft; it.name=$('#fName').value.trim(); }); $('#dlgFilter').returnValue=''; editBlock=null; });

/* ----- click, drag, resize, keys ----- */
let pull=null, dragged=false;
$('#grid').addEventListener('click',e=>{ if(dragged) return;
  const lk=e.target.closest('[data-link]'); if(lk) return Shortcuts.click(lk.closest('[data-item]').dataset.item,lk.dataset.link);
  const b=e.target.closest('[data-desk]'), host=e.target.closest('[data-item]'), it=host&&desk.items.find(i=>i.id===host.dataset.item);
  if(b){ const a=b.dataset.desk;
    if(a==='edit') deskEdit(!arranging); else if(a==='remove') deskRemove(it);
    else if(a==='menu'){ const r=b.getBoundingClientRect(); deskMenu(b,r.left,r.bottom+4); }
    else if(a==='filters') openFilters(it); else if(a==='addblock') deskAddBlock(); else if(a==='addlinks') Shortcuts.addBlock(); else if(a==='addlink') Shortcuts.add(it.id);
    else if(a==='add'){ $('#addQ').value=''; paintAdd(); $('#dlgAdd').showModal(); $('#addList').scrollTop=0; }
    else if(a==='undo') deskUndo(); else if(a==='fewer') deskColumns(-1); else if(a==='morec') deskColumns(1);
    else if(a==='reset'){ deskChange(()=>{ desk=starter(desk.cols); }); toast('Back to the starting desktop. Undo brings yours back.'); }
    return; }
  if(arranging) return; /* nothing opens while you are moving things */
  const mini=e.target.closest('.mini'); if(mini) return openThing(mini.dataset.ref);
  if(it&&!isBlock(it)) openThing(it.ref); });
$('#grid').addEventListener('change',e=>{ if(e.target.dataset.desk==='arrange'&&e.target.value) deskArrange(e.target.value); });
$('#grid').addEventListener('contextmenu',e=>{ if(e.target.closest('input,textarea')) return; e.preventDefault(); if(!e.target.closest('[data-item]')) return Folders.blank(e.clientX,e.clientY); deskMenu(e.target,e.clientX,e.clientY); });
$('#grid').addEventListener('pointerdown',e=>{ dragged=false; if(!arranging||e.button||e.ctrlKey) return;
  const corner=e.target.closest('.rs'), host=e.target.closest('[data-item]'); if(!host||(!corner&&e.target.closest('button,select,input'))) return;
  const it=desk.items.find(i=>i.id===host.dataset.item), mini=e.target.closest('.mini');
  if(isBlock(it)&&!corner&&!mini&&!e.target.closest('header')) return;
  const src=mini||host, r=src.getBoundingClientRect(), t=mini&&thing(mini.dataset.ref);
  pull={it:t?{kind:t.kind,ref:t.ref,w:1,h:1,copy:true}:it,src,host,size:!!corner,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,r,moving:false,spot:null}; });
window.addEventListener('pointermove',e=>{ if(!pull) return;
  if(!pull.moving){ if(Math.hypot(e.clientX-pull.x,e.clientY-pull.y)<5) return; pull.moving=dragged=true;
    pull.mark=document.createElement('div'); pull.mark.className='drop'; $('.desk').append(pull.mark);
    if(!pull.size){ const g=pull.ghost=pull.src.cloneNode(true); g.classList.add('dghost'); g.style.cssText=`width:${pull.r.width}px;height:${pull.r.height}px;--tag:${pull.src.style.getPropertyValue('--tag')||'#8f87c8'}`; document.body.append(g); pull.src.classList.add('lifting'); } }
  const view=$('#grid').getBoundingClientRect(); if(e.clientY>view.bottom-48) $('#grid').scrollTop+=16; else if(e.clientY<view.top+48) $('#grid').scrollTop-=16;
  const box=$('.desk').getBoundingClientRect(), sx=(box.width+GAP)/desk.cols, sy=rowH()+GAP, it=pull.it; let spot, shown;
  if(pull.size){ const w=clamp(Math.round((e.clientX-box.left-it.x*sx+GAP)/sx),1,desk.cols-it.x), h=it.kind==='links'?Shortcuts.height(it,w):clamp(Math.round((e.clientY-box.top-it.y*sy+GAP)/sy),1,MAXH); spot=shown=plan(it,it.x,it.y,w,h); pull.mark.textContent=it.kind==='links'?`${w} wide`:`${w} × ${h}, shows ${w*h}`; }
  else { pull.ghost.style.transform=`translate(${e.clientX-pull.dx}px,${e.clientY-pull.dy}px) rotate(-1.2deg)`;
    const x=clamp(it.copy?Math.floor((e.clientX-box.left)/sx):Math.round((e.clientX-pull.dx-box.left)/sx),0,desk.cols-it.w), y=Math.max(0,it.copy?Math.floor((e.clientY-box.top)/sy):Math.round((e.clientY-pull.dy-box.top)/sy));
    const home=it.copy&&(h=>e.clientX>h.left&&e.clientX<h.right&&e.clientY>h.top&&e.clientY<h.bottom)(pull.host.getBoundingClientRect());
    spot=home?null:plan(it,x,y); shown=home?null:spot||{x,y,w:it.w,h:it.h}; }
  pull.spot=spot; pull.mark.hidden=!shown; pull.mark.classList.toggle('no',!spot);
  if(shown){ pull.mark.style.cssText=at(shown); const need=shown.y+shown.h+2; if(need>$('.desk').style.gridTemplateRows.split(' ').length) $('.desk').style.gridTemplateRows=`repeat(${need},${rowH()}px)`; } });
function deskDrop(commit){ const p=pull; pull=null; if(!p?.moving) return; p.ghost?.remove(); setTimeout(()=>dragged=false);
  if(!commit||!p.spot) return drawGrid();
  if(!p.it.copy) return deskChange(()=>deskApply(p.it,p.spot));
  if(desk.items.some(i=>i.ref===p.it.ref)){ toast('That one is already on your desktop.'); return drawGrid(); }
  deskChange(()=>{ const it={id:newId(),kind:p.it.kind,ref:p.it.ref,...p.spot}; desk.items.push(it); settle(desk.items,it); }); }
window.addEventListener('pointerup',()=>deskDrop(true));
window.addEventListener('pointercancel',()=>deskDrop(false));
const ARROWS={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
$('#grid').addEventListener('keydown',e=>{
  const el=e.target.closest('.mini,[data-item]'); if(!el||e.target.closest('button,select')) return;
  const it=desk.items.find(i=>i.id===el.closest('[data-item]').dataset.item), mini=el.classList.contains('mini'), d=ARROWS[e.key];
  if(e.key==='Enter'||e.key===' '){ e.preventDefault(); if(it.kind==='links') Shortcuts.add(it.id); else if(it.kind==='block'&&!mini) openFilters(it); else if(!arranging) openThing(mini?el.dataset.ref:it.ref,true); }
  else if(d&&e.altKey&&!mini&&arranging){ e.preventDefault(); if(e.shiftKey&&!isBlock(it)) return;
    const spot=e.shiftKey?plan(it,it.x,it.y,clamp(it.w+d[0],1,desk.cols-it.x),it.kind==='links'?Shortcuts.height(it,clamp(it.w+d[0],1,desk.cols-it.x)):clamp(it.h+d[1],1,MAXH)):plan(it,clamp(it.x+d[0],0,desk.cols-it.w),Math.max(0,it.y+d[1]));
    if(spot&&['x','y','w','h'].some(k=>spot[k]!==it[k])) deskChange(()=>deskApply(it,spot)); }
  else if(d){ e.preventDefault(); const r=el.getBoundingClientRect(); let best=null, near=1e9;
    for(const o of $('#grid').querySelectorAll('.tile,.fb')){ if(o.contains(el)||el.contains(o)) continue; const s=o.getBoundingClientRect(), dx=s.x+s.width/2-r.x-r.width/2, dy=s.y+s.height/2-r.y-r.height/2, along=dx*d[0]+dy*d[1], cost=along+2*Math.abs(dx*d[1]+dy*d[0]); if(along>4&&cost<near){ near=cost; best=o; } }
    best?.focus(); }
  else if((e.key==='Delete'||e.key==='Backspace')&&!mini&&arranging){ e.preventDefault(); deskRemove(it); } });
document.addEventListener('click',e=>{ const ref=e.target.closest('[data-pin]')?.dataset.pin; if(ref) deskPin(ref); });

/* ---------- Actions ---------- */
let extraFolder=null;
function openNew(){ const pid=P[S.sel]?S.sel:C[S.sel]?.pid||NODES.get(S.sel)?.best?.pid||projects[0]?.id; const bare=NODES.get(S.sel); extraFolder=bare&&!bare.best&&bare.path&&!bare.lost?bare.path:null; $('#nProject').parentElement.hidden=!projects.length; $('#nProject').innerHTML=projects.map(p=>`<option value="${p.id}" ${p.id===pid?'selected':''}>${esc(p.name)}</option>`).join(''); $('#nName').value=''; $('#nMode').value=''; listFolders(); $('#dlgNew').showModal(); }
/* the folders this project's chats were run in; the one you are looking at is picked first */
function listFolders(){ const p=P[$('#nProject').value], here=NODES.get(S.sel)?.path||C[S.sel]?.f;
  const list=[...new Set([...(extraFolder?[extraFolder]:[]),...(here&&NODES.get('d:'+here)?.best?.pid===p?.id&&p?[here]:[]),...(p?.chats||[]).filter(c=>!c.x).map(c=>c.f)])];
  $('#nFolder').innerHTML=list.map(f=>`<option value="${esc(f)}">${esc(f)}</option>`).join('')||'<option value="">Choose a folder</option>'; listProfiles(); }
function pickedFolder(f){ extraFolder=f; listFolders(); $('#nFolder').value=f; summary(); }
function listProfiles(){ const p=P[$('#nProject').value], pre=chosen(p?.name);
  $('#nProfiles').innerHTML=PROFILES.map(m=>`<label><input type="radio" name="prof" value="${esc(m.id)}" ${m.id===pre?'checked':''}><i class="lamp" style="--c:${FAMILY[m.family].v}"></i><span class="clip">${esc(m.name)}<br><span class="soft small">${esc(m.note||'')}</span></span><span></span></label>`).join(''); summary(); }
function summary(){ const m=document.querySelector('[name=prof]:checked'); $('#nSummary').textContent=$('#nFolder').value?`Starts Claude Code in ${$('#nFolder').value} with ${PROFILES.find(x=>x.id===m?.value)?.name}, in ${$('#nTerm').value==='app'?'this app':'iTerm'}.`:'Choose a folder to start in.'; }
$('#formNew').addEventListener('change',e=>e.target.id==='nProject'?listFolders():summary());
$('#nPick').addEventListener('click',()=>host({op:'pick'}));
$('#dlgNew').addEventListener('close',()=>{ const ok=$('#dlgNew').returnValue==='go'; $('#dlgNew').returnValue=''; if(!ok) return; const folder=$('#nFolder').value; if(!folder) return toast('Choose a folder first.');
  App.newChat({folder,profile:document.querySelector('[name=prof]:checked')?.value,mode:$('#nMode').value,name:$('#nName').value.trim(),where:$('#nTerm').value}); });
document.addEventListener('change',e=>{ const name=e.target.dataset?.projprofile; if(name) store.set('projectProfile',{...store.get('projectProfile',{}),[name]:e.target.value}); });
document.addEventListener('click',e=>{ const id=e.target.closest('[data-useprofile]')?.dataset.useprofile; if(id){ store.set('profile',id); render(); } });

function applyDots(again){ const mine=store.get('dots',{}), root=document.documentElement.style;
  for(const [k,,usual] of DOT_LIST){ if(mine[k]) root.setProperty('--d-'+k,mine[k]); else root.removeProperty('--d-'+k); if(FAMILY[k]){ FAMILY[k].c=mine[k]||usual; root.setProperty('--'+k,FAMILY[k].c); } }
  if(again){ for(const k of K.values()) k.el.style.setProperty('--c',FAMILY[family(k.c.m)].c); sum(ROOT); render(); } }
function applyLook(){ document.documentElement.style.setProperty('--accent',look.accent); document.documentElement.dataset.density=look.density; store.set('look',look);
  $('#swatches').innerHTML=[['#a584ff','Violet'],['#5f9bff','Blue'],['#d68cff','Orchid'],['#c9d3ff','Ice']].map(([c,n])=>`<button type="button" data-accent="${c}" style="--c:${c}" aria-label="${n}" aria-pressed="${look.accent===c}"></button>`).join(''); $('#sDensity').value=look.density; $('#sMotion').value=look.motion; $('#sView').value=look.view; }
$('#sDensity').onchange=e=>{look.density=e.target.value;applyLook()}; $('#sMotion').oninput=e=>{look.motion=+e.target.value;applyLook()}; $('#sView').onchange=e=>{look.view=e.target.value;applyLook()};

const ACT={ new:openNew, newwindow(){ host({op:'newwindow'}); }, resetsubj(){ delete SUB[open.id]; store.set('foldersubjects',SUB); render(); }, up(){step('ArrowUp')}, down(){step('ArrowDown')}, look(){Settings.open()}, side(){Panels.toggleMenu()}, menuside(){Panels.moveMenu()}, web(){Panels.toggleWeb()}, retest(){host({op:'netcheck'})}, tailscale(){host({op:'tailscale'})}, fit(){whole()}, edit(){toggleEdit()}, addfolder(){addFolder()}, realfolder(){Folders.add()}, renamefolder(){startName()}, removefolder(){removeFolder()}, undo(){undo()}, resettree(){resetTree()}, back(){setView(S.back)}, 
  closeinfo(){S.sel=null;render()}, foldall(){S.treeOpen.clear();GROUPS.forEach(g=>S.treeOpen.add(g));render()}, resume(){resume(S.sel,{profile:$('#resumeWith')?.value})}, iterm(){resume(S.sel,{where:'iterm',profile:$('#resumeWith')?.value})}, chatcmds(){App.commandsFor(C[S.sel].sid)}, editprofiles(){host({op:'editProfiles'})},
  };
document.addEventListener('click',e=>{ const t=e.target.closest('[data-act],[data-view],[data-zoom],[data-space],[data-project],[data-twist],[data-sel],[data-accent]'); if(!t) return; const d=t.dataset;
  if(d.act) ACT[d.act](); else if(d.view) d.view==='appr'?Approvals.home():setView(d.view); else if(d.zoom) zoom(+d.zoom); else if(d.accent){look.accent=d.accent;applyLook();render()}
  else if('space' in d){ spaceTo(d.space||null); }
  else if(d.project){ S.sel=d.project; setView('project'); $('#project').scrollTop=0; }
  else if(d.twist){ S.treeOpen.has(d.twist)?S.treeOpen.delete(d.twist):S.treeOpen.add(d.twist); if(P[d.twist]) S.sel=d.twist; glide('#tree .row[role]',render); refocus('twist',d.twist); }
  else if(d.sel){ if(C[d.sel]&&tap(d.sel)) return; S.sel=d.sel; if(S.view==='graph'&&C[d.sel]) pickChat(d.sel); else render(); refocus('sel',d.sel); } });
function refocus(k,v){ if(S.view==='tree') [...document.querySelectorAll('#tree .row')].find(r=>r.dataset[k]===v)?.focus({preventScroll:true}); }
document.addEventListener('input',e=>{ if(e.target.dataset.note) notes[e.target.dataset.note]=e.target.value; });
document.addEventListener('change',e=>{ if('sort' in e.target.dataset){ S.sort=e.target.value; render(); } });
/* the top search: type anywhere, see every chat that matches, open it in place; filters and the tree live here too */
let qf='', qsug=null;
const QFILTERS=[['All',''],['Needs you','needs'],['Open now','open']];
function paintQ(){
  if(!qsug){ qsug=document.createElement('div'); qsug.id='qsug'; qsug.hidden=true; document.querySelector('header .search').append(qsug);
    qsug.addEventListener('click',e=>{ const id=e.target.closest('[data-qsug]')?.dataset.qsug, f=e.target.closest('[data-qf]');
      if(f){ qf=f.dataset.qf; return paintQ(); }
      if(e.target.closest('[data-qtree]')){ qsug.hidden=true; $('#q').value=''; S.q=''; return setView('tree'); }
      if(id){ qsug.hidden=true; $('#q').value=''; S.q=''; resume(id); } }); }
  const q=$('#q').value.trim().toLowerCase(); if(!q){ qsug.hidden=true; return; }
  const hits=ALL.filter(c=>!c.x && (qf!=='needs'||needsYou(c)) && (qf!=='open'||!!c.live) && `${c.t} ${P[c.pid].name} ${c.f}`.toLowerCase().includes(q)).sort((a,b)=>a.d-b.d).slice(0,20);
  qsug.innerHTML=`<div class="qf" role="group" aria-label="Filter results">${QFILTERS.map(([n,v])=>`<button type="button" data-qf="${v}" aria-pressed="${qf===v}">${n}</button>`).join('')}<span class="grow"></span><button type="button" data-qtree title="See every chat as a tree">Tree</button></div>`
    +(hits.length?hits.map(c=>`<button type="button" class="found" data-qsug="${c.id}"><span class="clip"><b>${esc(c.t)}</b><span class="soft small">${esc(P[c.pid].name)}</span></span></button>`).join(''):'<p class="soft small" style="padding:6px 8px">No chat matches.</p>');
  qsug.hidden=false;
}
$('#q').addEventListener('input',e=>{ S.q=e.target.value.trim().toLowerCase(); flyToMatch(); render(); paintQ(); });
$('#q').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); qsug?.querySelector('[data-qsug]')?.click(); } if(e.key==='Escape'){ if(qsug) qsug.hidden=true; $('#q').blur(); } });
document.addEventListener('click',e=>{ if(qsug&&!e.target.closest('.search')) qsug.hidden=true; });
/* Tab moves around the controls you reach for while chatting: message box, effort, send, New chat, search */
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  const pane = document.querySelector('#term:not([hidden]) .chatpane:not([hidden])');
  if (!pane || !pane.offsetWidth || document.querySelector('dialog[open]')) return;
  const box = pane.querySelector('textarea');
  if (e.target === box && pane.querySelector('.slash:not([hidden])')) return; /* the slash list uses Tab to pick a command */
  const ring = [box, pane.querySelector('[data-menu="effort"]'), pane.querySelector('[data-send]'), document.querySelector('aside .primary[data-act="new"]'), $('#q')].filter(Boolean);
  e.preventDefault(); e.stopPropagation();
  ring[(ring.indexOf(document.activeElement) + 1) % ring.length].focus();
}, true);
document.addEventListener('keydown',e=>{ if((e.metaKey||e.ctrlKey)&&e.key==='k'){ e.preventDefault(); $('#q').focus(); $('#q').select(); return; }  if(S.view==='graph'&&!document.querySelector('dialog[open]')&&!e.target.isContentEditable&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.target.matches?.('input,select,textarea')){ const K={Escape:home,ArrowUp:()=>step(e.key,e.shiftKey),ArrowDown:()=>step(e.key,e.shiftKey),ArrowLeft:()=>step(e.key,e.shiftKey),ArrowRight:()=>step(e.key,e.shiftKey)}[e.key]; if(K){ e.preventDefault(); K(); return; } }
  const r=e.target.closest?.('#tree [role=treeitem]'); if(!r) { if(e.key==='Enter'&&e.target.matches?.('.row')) e.target.click(); return; } const all=[...document.querySelectorAll('#tree [role=treeitem]')], i=all.indexOf(r), open=r.getAttribute('aria-expanded');
  const go=n=>{ if(n){ r.tabIndex=-1; n.tabIndex=0; n.focus(); } };
  if(e.key==='ArrowDown') go(all[i+1]); else if(e.key==='ArrowUp') go(all[i-1]); else if(e.key==='ArrowRight'&&open==='false'||e.key==='ArrowLeft'&&open==='true'||e.key==='Enter') r.click(); else return; e.preventDefault(); });

/* the screen is drawn by the last script, side.js, once every part is loaded */

/* clicking the dimmed area outside a pop-up closes it */
document.addEventListener('click', e => {
  const d = e.target.closest?.('dialog'); if (!d || !d.open || e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
}, true);
