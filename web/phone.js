/* ---------- Settings, Phone: four steps that turn green as they are done ---------- */
const Phone = (() => {
  const list = $('#pSteps'); let now = null, code = '', hideT = 0, tick = 0, was = '', busy = false;
  const send = what => host({ op: 'phone', do: what });
  const button = (what, text, main) => `<button type="button" class="${main ? 'primary' : 'plain'}" data-phone="${what}"${busy && (what === 'on' || what === 'off') ? ' disabled' : ''}>${text}</button>`;
  const step = (n, done, later, title, text, side = '', more = '') => `<li class="${done ? 'done' : ''}${later ? ' later' : ''}"><span class="n">${done ? '✓' : n}</span><div><b>${title}</b><span class="soft small">${text}</span></div><div class="two2">${side}</div>${more}</li>`;
  function paint() {
    if (!now) return;
    const net = now.tailscale === 'on', up = now.on && now.running, secs = now.at ? Date.now() / 1000 - now.at : 0, seen = now.at > 0;
    const html = step(1, net, false, 'Tailscale on this Mac and your phone', net ? 'On, on this Mac. On your phone, get Tailscale from the App Store or Google Play and sign in with the same account.' : now.tailscale === 'off' ? 'Tailscale is installed but not connected. Open it and switch it on.' : 'Install Tailscale here and on your phone, and sign in to both with the same account.', net ? '' : button('tailscale', now.tailscale === 'off' ? 'Open Tailscale' : 'Get Tailscale', true))
      + step(2, up, !net && !now.on, 'Turn on the phone page', up ? 'Running. Only devices on your Tailscale can reach it.' : now.on ? (net ? 'Starting…' : 'Waiting for Tailscale.') : 'This Mac then answers your phone, and nothing else.', now.on ? button('off', 'Turn off') : button('on', 'Turn on', net))
      + step(3, now.password, !up, 'Choose a password', now.password ? 'Set. Your phone asks for it, and again after 10 minutes without a touch.' : 'Worth doing: without it, anyone holding your link or your unlocked phone can use your chats.', up ? button('password', now.password ? 'Change' : 'Choose password', !now.password) : '')
      + step(4, seen, !up, 'Open it on your phone', (seen ? `Last used by ${esc(now.who || 'a phone')}, ${secs < 90 ? 'just now' : shortAgo(secs / 86400)}. ` : '') + 'Point your phone’s camera at the code and tap the link. Then press Share and Add to Home Screen to keep it as an app.', up ? (code ? button('hide', 'Hide code') : button('qr', 'Show code', now.password && !seen)) + button('copy', 'Copy link') : '',
        code && up ? `<div class="qr"><img src="${code}" alt="Code for your phone’s camera"><span class="soft small">${now.password ? 'The code holds only the address. Your password is not in it.' : 'Keep this to yourself: this code alone opens your chats. It hides itself after a minute.'}</span></div>` : '');
    if (html !== was) { was = html; list.innerHTML = html; }
  }
  const forget = () => { clearTimeout(hideT); code = ''; paint(); };
  $('#dlgLook').addEventListener('click', e => {
    const what = e.target.closest('[data-phone]')?.dataset.phone; if (!what) return;
    if (what === 'hide') return forget();
    if (what === 'renew') return App.ask('Disconnect every phone?', 'The link and code you use now stop working. You then scan a new code.', [['Disconnect', () => { forget(); send('renew'); }]]);
    if (what === 'on' || what === 'off') { busy = true; setTimeout(() => { busy = false; paint(); }, 1600); forget(); }
    if (what === 'on') now.on = true; send(what); paint();
  });
  return {
    state(s) { if (now && s.password !== now.password) forget(); now = s; paint(); },
    code(src) { code = src; paint(); list.querySelector('.qr')?.scrollIntoView({ block: 'nearest' }); clearTimeout(hideT); hideT = setTimeout(forget, 60000); },
    /* kept up to date only while you are looking at it */
    watch(on) { clearInterval(tick); if (on) { send('state'); tick = setInterval(() => send('state'), 2000); } else forget(); },
  };
})();
