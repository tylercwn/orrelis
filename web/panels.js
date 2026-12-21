/* The two side panels: the menu (spaces, recents, pinned) and the web panel (websites and mockups).
   Both can be hidden, resized and moved to the other side. The web panel itself is drawn by the Mac side. */
const Panels = (() => {
  const saved = store.get('panels', {});
  const st = { menu: { side: 'left', w: 216, open: true, ...saved.menu }, web: { side: 'right', ...saved.web } };
  const app = $('#app'), save = () => store.set('panels', st);
  function paint() {
    app.classList.toggle('menu-right', st.menu.side === 'right');
    app.classList.toggle('slim', !st.menu.open);
    app.classList.toggle('web-left', st.web.side === 'left');
    app.style.setProperty('--sw', st.menu.w + 'px');
  }
  const sizer = $('#sizer');
  sizer.addEventListener('pointerdown', e => { sizer.setPointerCapture(e.pointerId); sizer.dataset.on = 1; });
  sizer.addEventListener('pointermove', e => {
    if (!sizer.dataset.on) return;
    st.menu.w = Math.round(Math.max(176, Math.min(360, st.menu.side === 'right' ? innerWidth - e.clientX : e.clientX)));
    paint();
  });
  sizer.addEventListener('pointerup', () => { delete sizer.dataset.on; save(); });
  // the window has no title bar of its own, so empty space along the top moves it
  addEventListener('mousedown', e => { if (!e.button && e.clientY < 52 && !e.target.closest('button,input,select,a,label,summary,.sizer,.bar,.tools,.ttab,.navrow,dialog')) host({ op: 'drag' }); });
  paint();
  host({ op: 'panel', do: 'side', side: st.web.side });
  return {
    toggleMenu() { st.menu.open = !st.menu.open; save(); paint(); },
    moveMenu() { st.menu.side = st.menu.side === 'right' ? 'left' : 'right'; save(); paint(); },
    toggleWeb() { host({ op: 'panel', do: 'toggle' }); },
    webSide(side) { st.web.side = side; save(); paint(); },
  };
})();
