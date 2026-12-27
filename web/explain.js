/* Says in plain words what a request would do. `says` is one line; `notes` are things found in the request itself, the ones to check first.
   ponytail: looks for known words, it does not run or fully understand a command; add a line to FINDS when something is missed. */
const Explain = (() => {
  const START = String.raw`(?:^|[\n;&|(\x60'"{]|\b(?:sudo|then|do|else|exec|nohup|time|command|env)\s|\bxargs\s(?:-\S+\s+(?:\d+\s+)?)*)\s*(?:\w+=\S*\s+)*(?:[\w./~-]*/)?`;
  const cmd = words => new RegExp(START + '(?:' + words + ')', 'm');
  /* [what to look for, what to say, worth a warning] */
  const FINDS = [
    [cmd(String.raw`(?:rm|rmdir|unlink|shred|srm)\s`), 'Deletes files for good, not to the Bin', 1],
    [/\s-delete\b|\bgit\s(?:-C\s+\S+\s+)?clean\b|shutil\.rmtree|os\.(?:remove|unlink|rmdir)\(|\.unlink\(|\bfs\.(?:rm|unlink|rmdir)/, 'Deletes files for good, not to the Bin', 1],
    [cmd(String.raw`trash\s`), 'Moves files to the Bin', 1],
    [cmd(String.raw`(?:dd|mkfs\S*|fdisk)\s`), 'Writes straight to a disk', 1],
    [/\bdiskutil\s+(?:erase|partition|reformat|apfs\s+delete)/i, 'Erases or changes a disk', 1],
    [/\bgit\b[^\n;|&]{0,200}\s(?:reset\s+--hard|checkout\s+--\s|restore\s|branch\s+-D|stash\s+(?:drop|clear))/, 'Throws away unsaved code changes', 1],
    [/\bgit\b[^\n;|&]{0,200}\spush\b[^\n;|&]{0,200}\s(?:-f\b|--force)/, 'Overwrites the online copy of the code', 1],
    [/\bgit\b[^\n;|&]{0,200}\spush\b/, 'Uploads code to its online copy', 1],
    [/\bgh\s+(?:release|pr|issue|repo|gist)\s+(?:create|edit|delete|merge|close|comment|upload)\b|\b(?:npm|yarn|pnpm)\s+publish\b/, 'Publishes or changes something online', 1],
    [/\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE)\b|\bDELETE\s+FROM\b/i, 'Deletes data from a database', 1],
    [cmd(String.raw`sudo\s`), 'Uses administrator rights', 1],
    [/\bcurl\b[^|\n]{0,600}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|\bwget\b[^|\n]{0,600}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/, 'Downloads a script and runs it straight away', 1],
    [/\bcurl\b(?:[^\n;|&]|&(?![&\s])|\\\n){0,600}\s(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--request\s+(?:POST|PUT|PATCH|DELETE)|-d\b|--data|-F\b|--form|-T\b|--upload-file|--json)/, 'Sends data to a web address', 1],
    [cmd(String.raw`(?:kill|pkill|killall)\s`), 'Stops running programs', 1],
    [cmd(String.raw`(?:shutdown|reboot|halt)\b`), 'Restarts or shuts down the computer', 1],
    [/\bsecurity\s+(?:find|dump|export|unlock|delete)-|(?:^|[\s/"'=])(?:\.env\b|\.ssh\/|\.aws\/|\.gnupg\/|secrets?\/|credentials\b)|\b(?:password|api_key|token)s?\.(?:txt|json)\b/im, 'Touches passwords or keys', 1],
    [cmd(String.raw`(?:ssh|sftp|ha-ssh)\s`), 'Works on another computer', 1],
    [/\b(?:scp|rsync)\b[^\n;|&]{0,300}\s[^\s:]+:\S*/, 'Copies files to or from another computer', 1],
    [cmd(String.raw`(?:defaults\s+(?:write|delete)|launchctl|crontab|systemsetup|networksetup|scutil|tccutil|chmod|chown)\b`), 'Changes settings or permissions on this computer', 1],
    [/\b(?:brew|pip3?|npm|pnpm|yarn|gem|cargo|apt|apt-get)\s+(?:-\S+\s+)*(?:install|add|i|upgrade|uninstall|remove)\b|\bnpx\s/, 'Installs, updates or removes software', 1],
    [cmd(String.raw`osascript\b`), 'Controls other apps', 1],
    [cmd(String.raw`(?:mv|cp|ditto|install|ln|tee|rsync)\s|sed\s+(?:-\S+\s+)*-i`), 'Moves, copies or replaces files', 0],
    [/(?:^|[^0-9&>=\-<])>>?\s*(?!\s*(?:&|\/dev\/))["'~\w$./]/m, 'Saves output to a file', 0],
    [/\bgit\b[^\n;|&]{0,200}\scommit\b/, 'Saves a version of the code', 0],
  ];
  const SCRIPT = /\b(?:python3?|node|ruby|perl|php|swift|bash|zsh|sh)\b\s+(?:-\w+\s+)*(?:<<|-[ce]\b|-(?=\s|$)|["']?[\w$./~-]+\.(?:py|c?m?js|rb|pl|php|swift|sh)\b)|(?:^|[\n;&|]\s*)(?:\.\/|\/|~\/)[^\s;|&]+\.sh\b/m;
  const QUIET = /^(?:\/dev|\/usr|\/bin|\/sbin|\/opt|\/tmp|\/private\/(?:tmp|var)|\/var|\/etc\/hosts)(?:\/|$)/; /* the computer's own programs and scratch space */
  const tail = p => String(p || '').replace(/\/+$/, '').split('/').pop();
  const dir = p => String(p || '').replace(/\/[^/]*$/, '');
  const lines = s => { const n = String(s ?? '') === '' ? 0 : String(s).replace(/\n$/, '').split('\n').length; return `${n.toLocaleString('en')} line${n === 1 ? '' : 's'}`; };
  const tilde = p => p.replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
  const within = (p, cwd) => { const a = tilde(p), b = tilde(String(cwd || '').replace(/\/+$/, '')); return !b || a === b || a.startsWith(b + '/'); };
  const list = (all, max = 3) => all.slice(0, max).join(', ') + (all.length > max ? ` and ${all.length - max} more` : '');

  /* folders and files named in a command that are not in this chat's folder */
  function outside(text, cwd) {
    const found = new Set();
    for (const m of text.matchAll(/"((?:~|\$HOME|\/)[^"\n]*)"|'((?:~|\/)[^'\n]*)'|(?:^|[\s=(>:])((?:~|\$HOME)?\/(?:\\.|[^\s"'\\;|&()<>*?\x60$])+)/gm)) {
      const p = (m[1] ?? m[2] ?? m[3]).replace(/^\$HOME/, '~').replace(/\\(.)/g, '$1');
      if (!/^(?:~\/|\/(?:Users|Applications|Library|System|Volumes|etc|private\/etc|home)(?:\/|$))/.test(p) || QUIET.test(p) || within(p, cwd)) continue;
      found.add(tilde(p).split('/').slice(0, 4).join('/'));
    }
    return [...found];
  }
  const hosts = text => [...new Set([...text.matchAll(/\bhttps?:\/\/(?:[^\s/@"']*@)?([\w.-]+)/g)].map(m => m[1].toLowerCase()).filter(h => !/^(?:localhost|127\.|0\.0\.0\.0|www\.w3\.org$|www\.apple\.com$)/.test(h)))];

  function bash(i, cwd) {
    const text = String(i.command || ''), notes = [], say = (t, warn) => { if (!notes.some(n => n.text === t)) notes.push({ text: t, warn: !!warn }); };
    for (const [find, words, warn] of FINDS) if (find.test(text) && !(words.startsWith('Uploads code') && notes.some(n => n.text.startsWith('Overwrites the online')))) say(words, warn);
    const far = outside(text, cwd), web = hosts(text);
    if (far.length) say(`Goes outside this chat’s folder: ${list(far)}`, notes.some(n => /^(?:Deletes files|Moves|Saves output|Changes settings)/.test(n.text))); /* looking is common, changing is worth a warning */
    if (/\b(?:curl|wget|urlopen|requests\.|fetch\()/.test(text) || web.length && /\b(?:git|open|playwright\S*)\b/.test(text)) say(web.length ? `Uses the internet: ${list(web)}` : 'May use the internet or your network', 0);
    if (SCRIPT.test(text)) say('Runs a script. This summary may miss what the script does, so read it if you are unsure.', 0);
    if (i.dangerouslyDisableSandbox) say('Runs without the usual safety limits', 1);
    if (i.run_in_background) say('Keeps running in the background', 0);
    return { says: String(i.description || '').trim() || 'Runs a command on this Mac. Claude gave no description.', by: i.description ? 'claude' : '', notes };
  }
  function file(i, cwd, says, looks) {
    const p = String(i.file_path || i.notebook_path || i.path || ''), notes = [];
    if (p.startsWith('/') && !QUIET.test(p) && !within(p, cwd)) notes.push({ text: `Outside this chat’s folder: ${tilde(dir(p))}`, warn: !looks });
    else if (p) notes.push({ text: `In ${tilde(dir(p)) || 'this chat’s folder'}`, warn: false });
    if (/(?:^|\/)(?:\.env[^/]*|\.ssh|\.aws|\.gnupg|secrets?|credentials)(?:\/|$)/i.test(p)) notes.unshift({ text: 'Touches passwords or keys', warn: true });
    return { says, by: '', notes };
  }
  /* any other tool: its name in words, and what it was given */
  function other(name, shown, i) {
    const [, from, tool] = name.match(/^mcp__(.+?)__(.+)$/) || [null, '', name], words = tool.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    const steps = Object.values(i).find(v => Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object')) || [];
    const kinds = [...new Set(steps.map(x => x.name || x.type || x.action).filter(x => typeof x === 'string'))].map(k => k.replace(/_/g, ' '));
    const about = [i.action_summary, i.description, i.element, i.title, i.name, i.url, i.query, i.action].find(v => typeof v === 'string' && v.trim());
    const all = [words, ...kinds, typeof i.action === 'string' ? i.action : ''].join(' '), notes = [];
    if (/\b(?:delete|remove|trash|clear|erase|cancel)/i.test(all)) notes.push({ text: 'Deletes or removes something', warn: true });
    if (/\b(?:send|publish|reply|forward|post|share)\b/i.test(all)) notes.push({ text: 'Sends or shares something', warn: true });
    if (/\b(?:order|pay|purchase|checkout)\b/i.test(all)) notes.push({ text: 'May spend money', warn: true });
    if (/\b(?:create|update|edit|write|move|rename|deploy|activate)/i.test(all)) notes.push({ text: 'Creates or changes something', warn: false });
    if (steps.length) notes.push({ text: `${steps.length} step${steps.length === 1 ? '' : 's'}${kinds.length ? ': ' + list(kinds, 5) : ''}`, warn: false });
    const site = typeof i.url === 'string' && hosts(i.url)[0]; if (site) notes.push({ text: `Uses the internet: ${site}`, warn: false });
    if (typeof i.code === 'string' || typeof i.function === 'string' || /javascript/.test(words)) notes.push({ text: 'Runs a script. This summary may miss what the script does, so read it if you are unsure.', warn: false });
    const by = from ? `Uses ${from.replace(/^(?:claude_ai|plugin)_/, '').replace(/[_-]+/g, ' ')} to ${words}` : `Uses ${shown || words}`;
    return { says: by + (about ? `: ${about.slice(0, 160)}` : ''), by: '', notes };
  }
  function make(req, cwd) {
    const name = req.tool_name || '', i = req.input || {}, f = tail(i.file_path || i.notebook_path);
    if (name === 'AskUserQuestion' || name === 'ExitPlanMode') return null;
    const s = name === 'Bash' ? bash(i, cwd)
      : name === 'Edit' ? file(i, cwd, `Changes ${f}${i.replace_all ? ' everywhere this text appears' : ''}: takes out ${lines(i.old_string)} and puts in ${lines(i.new_string)}`)
      : name === 'MultiEdit' ? file(i, cwd, `Makes ${i.edits?.length || 0} changes to ${f}`)
      : name === 'Write' ? file(i, cwd, `Writes the file ${f} (${lines(i.content)}). If it already exists, it is replaced.`)
      : name === 'NotebookEdit' ? file(i, cwd, `Changes the notebook ${f}`)
      : name === 'Read' ? file(i, cwd, `Reads ${f}. Nothing is changed.`, true)
      : name === 'Glob' || name === 'Grep' ? file(i, cwd, `Searches your files for ${i.pattern || 'something'}. Nothing is changed.`, true)
      : name === 'WebFetch' ? { says: `Reads a web page on ${hosts(String(i.url))[0] || i.url}`, by: '', notes: [] }
      : name === 'WebSearch' ? { says: `Searches the web for “${i.query || ''}”`, by: '', notes: [] }
      : name === 'Agent' || name === 'Task' ? { says: `Starts a helper: ${i.description || 'no description given'}`, by: '', notes: [] }
      : other(name, req.display_name, i);
    s.notes.sort((a, b) => b.warn - a.warn);
    return s;
  }
  /* an unusual request must never stop the question itself from showing */
  const of = (req, cwd) => { try { return make(req, cwd); } catch (e) { return { says: 'No summary for this one. Read the request below.', by: '', notes: [] }; } };
  const html = s => s ? `<div class="why"><p class="says">${esc(s.says)}</p>${s.by ? '<p class="soft small">Claude’s own description</p>' : ''}${s.notes.length ? `<ul>${s.notes.map(n => `<li${n.warn ? ' class="warn"' : ''}>${esc(n.text)}</li>`).join('')}</ul>` : ''}</div>` : '';
  return { of, html };
})();
if (typeof module !== 'undefined') module.exports = Explain;
