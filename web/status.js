/* The small buttons at the bottom of the menu: connection speed and Tailscale. The Mac side does the measuring. */
const Status = (() => {
  // your scale: 0 to 1 Mbps fills the first half, 1 to 50 the next quarter, 50 to 300 the last quarter
  const fill = m => m <= 1 ? 50 * m : m <= 50 ? 50 + 25 * (m - 1) / 49 : 75 + 25 * Math.min(1, (m - 50) / 250);
  const TS = { on: 'Tailscale is on and connected', stuck: 'Tailscale is on but not connected', off: 'Tailscale is off' };
  function show(s) {
    const meter = $('#wifi .meter'), label = $('#wifi span:last-child'), known = s.mbps !== undefined;
    const speed = known ? `${s.mbps < 10 ? s.mbps.toFixed(1) : Math.round(s.mbps)} Mbps` : '';
    meter.dataset.net = s.net;
    meter.firstElementChild.style.width = `${s.net === 'up' ? (known ? fill(s.mbps) : 0) : 100}%`;
    label.textContent = s.net === 'off' ? 'Wi-Fi off' : s.net === 'down' ? 'No internet' : speed || 'Wi-Fi';
    $('#wifi').title = `${s.net === 'up' ? (speed ? `Download speed ${speed}` : 'Measuring the speed') : label.textContent}. Click to measure again.`;
    $('#ts .light').dataset.s = s.tailscale;
    $('#ts').title = `${TS[s.tailscale]}. Click to open it.`;
  }
  host({ op: 'netcheck' });
  return { show, fill };
})();
