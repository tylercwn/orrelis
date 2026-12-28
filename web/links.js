/* Web links in chats. Click: a window on the right, or your browser if Settings says so. Control-click or right-click: either one, or copy. */
const Links = (() => {
  const URLS = /(?:https?:\/\/|www\.)[^\s<>"'`|\\]+/gi;
  // a sentence's full stop or closing bracket is not part of the address
  const trim = s => { for (;;) { const c = s.slice(-1); if (/[.,;:!?*…\]}]/.test(c) || (c === ')' && s.split('(').length < s.split(')').length)) s = s.slice(0, -1); else return s; } };

  function linkify(root) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), found = root.nodeType === 3 ? [root] : [];
    while (walk.nextNode()) found.push(walk.currentNode);
    for (const node of found) {
      if (!node.parentElement?.closest('.clog') || node.parentElement.closest('a,button,textarea')) continue;
      const text = node.data, parts = []; let at = 0;
      for (const match of text.matchAll(URLS)) {
        const shown = trim(match[0]), a = document.createElement('a');
        a.href = /^www\./i.test(shown) ? 'https://' + shown : shown; a.title = a.href; a.textContent = shown;
        parts.push(text.slice(at, match.index), a); at = match.index + shown.length;
      }
      if (parts.length) node.replaceWith(...parts, text.slice(at));
    }
  }
  new MutationObserver(all => all.forEach(m => m.addedNodes.forEach(linkify))).observe(document.body, { childList: true, subtree: true });

  const link = e => e.target.closest?.('.clog a[href]');
  let menu = null, list = [], usual = '';
  const name = () => list.find(b => b.id === prefs().browser)?.name || usual || 'your browser';
  const shut = () => { menu?.remove(); menu = null; };
  document.addEventListener('click', e => { const a = link(e); if (!a) return; e.preventDefault(); if (!e.ctrlKey) host({ op: prefs().links === 'browser' ? 'outside' : 'link', url: a.href }); }); /* control-click only opens the menu */
  document.addEventListener('contextmenu', e => {
    shut(); const a = link(e); if (!a) return; e.preventDefault();
    menu = document.createElement('div'); menu.className = 'linkmenu'; menu.setAttribute('role', 'menu');
    const item = (op, text) => `<button type="button" role="menuitem" data-op="${op}">${esc(text)}</button>`;
    menu.innerHTML = (a.protocol === 'mailto:' ? item('link', 'Write an email') : item('link', 'Open in Orrelis') + item('outside', 'Open in ' + name())) + item('copylink', 'Copy link');
    menu.addEventListener('click', ev => { const op = ev.target.dataset.op; if (!op) return; host({ op, url: a.href }); shut(); });
    (a.closest('dialog') || document.body).append(menu); // inside a pop-up, or it would hide behind it
    const x = Math.min(e.clientX, innerWidth - menu.offsetWidth - 8), y = Math.min(e.clientY, innerHeight - menu.offsetHeight - 8);
    menu.style.left = x + 'px'; menu.style.top = y + 'px';
    const real = menu.getBoundingClientRect(); // a pop-up can shift where "fixed" counts from
    menu.style.left = 2 * x - real.left + 'px'; menu.style.top = 2 * y - real.top + 'px';
    menu.firstChild.focus({ preventScroll: true });
  });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.linkmenu')) shut(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu) { e.preventDefault(); e.stopImmediatePropagation(); shut(); } }, true);
  document.addEventListener('scroll', shut, true);
  window.addEventListener('blur', shut);

  return {
    ask() { host({ op: 'browsers', use: prefs().browser }); }, /* the Mac side calls this once the page is up */
    /* the browsers on this Mac, for the menu above and the list in Settings */
    browsers(found, own) {
      list = found; usual = own; const pick = prefs().browser, gone = pick && !list.some(b => b.id === pick);
      $('#sBrowser').innerHTML = `<option value="">Your Mac’s usual browser${usual ? ` (${esc(usual)})` : ''}</option>` + list.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('') + (gone ? `<option value="${esc(pick)}">Not on this Mac any more</option>` : '');
      $('#sBrowser').value = pick; $('#sLinks').value = prefs().links;
    },
  };
})();
