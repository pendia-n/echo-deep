(() => {
  const script = document.currentScript;
  if (!script) return;
  const app = script.dataset.balaganApp || '';
  const selector = script.dataset.balaganTarget || 'canvas';
  const mode = script.dataset.balaganMode === 'passby' ? 'passby' : 'limited';
  const limit = Math.max(1, Math.min(2, Number(script.dataset.balaganLimit) || 1));
  const hub = 'https://balagan.live';
  let mounted = false;
  let cards = [];
  let index = 0;
  let refreshTimer = 0;
  let mountTimer = 0;
  let visibilityTimer = 0;
  let layer;
  let host;
  let canvasRef;
  let wasVisible = false;

  const css = `
    .balagan-world-ads{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:4;perspective:900px}
    .balagan-world-ad{position:absolute;display:block;width:clamp(74px,10vw,138px);aspect-ratio:1.28/1;padding:4px;border:1px solid rgba(255,244,209,.78);border-radius:8px;background:linear-gradient(145deg,#c59b63,#59433d 60%,#302b39);box-shadow:0 10px 24px rgba(11,21,24,.35),inset 0 1px 2px rgba(255,255,255,.55);pointer-events:auto;transform-style:preserve-3d;will-change:transform,opacity}
    .balagan-world-ad img{display:block;width:100%;height:100%;border-radius:4px;object-fit:cover;image-rendering:auto;background:#24353b}
    .balagan-world-ad:focus-visible{outline:3px solid #ffdc72;outline-offset:3px}
    .balagan-world-ad[data-slot="0"]{top:26%;right:3%;transform:rotateY(-9deg) rotateX(3deg)}
    .balagan-world-ad[data-slot="1"]{top:48%;right:8%;transform:rotateY(-7deg) rotateX(2deg)}
    .balagan-world-ad.is-passing{top:36%;left:0;animation:balagan-world-pass 17s linear both}
    @keyframes balagan-world-pass{0%{transform:translate3d(112vw,8px,-30px) rotateY(-12deg) scale(.74);opacity:0}10%{opacity:1}55%{transform:translate3d(10vw,0,0) rotateY(0) scale(1)}90%{opacity:1}100%{transform:translate3d(-155px,-5px,-20px) rotateY(10deg) scale(.82);opacity:0}}
    @media(max-width:600px){.balagan-world-ad{width:clamp(70px,19vw,108px)}.balagan-world-ad[data-slot="0"]{top:30%;right:2%}.balagan-world-ad[data-slot="1"]{top:49%;right:3%}.balagan-world-ad.is-passing{top:35%}}
    @media(prefers-reduced-motion:reduce){.balagan-world-ad.is-passing{animation-duration:30s}}
  `;

  function visible(el) {
    if (!el?.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) return false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    }
    return !document.hidden;
  }

  function metric(event, id) {
    const data = new URLSearchParams({ event, id });
    fetch(hub + '/api/sponsors/event', { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: data, keepalive: true }).catch(() => {});
  }

  function clear() {
    cards = [];
    index = 0;
    if (layer) layer.replaceChildren();
  }

  async function loadCampaign(row) {
    if (!row?.id || !row.count || !row.link) return null;
    let dest;
    try { dest = new URL(row.link); } catch { return null; }
    if (dest.protocol !== 'https:') return null;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.src = `${hub}/api/sponsors/media?id=${encodeURIComponent(row.id)}&n=0`;
    try { await image.decode(); } catch { return null; }
    const thumb = document.createElement('canvas');
    thumb.width = 288;
    thumb.height = 180;
    const ctx = thumb.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.fillStyle = '#283b40';
    ctx.fillRect(0, 0, thumb.width, thumb.height);
    const scale = Math.max(thumb.width / image.naturalWidth, thumb.height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.drawImage(image, (thumb.width - w) / 2, (thumb.height - h) / 2, w, h);
    const small = new Image();
    small.src = thumb.toDataURL('image/webp', .48);
    try { await small.decode(); } catch { return null; }
    return { id: row.id, link: dest.href, image: small };
  }

  function cardFor(item, slot, passing = false) {
    const a = document.createElement('a');
    a.className = 'balagan-world-ad' + (passing ? ' is-passing' : '');
    a.dataset.slot = String(slot);
    a.href = item.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer sponsored';
    a.setAttribute('aria-label', 'Open sponsor');
    const img = document.createElement('img');
    img.src = item.image.src;
    img.alt = 'Sponsor image';
    img.loading = 'eager';
    a.append(img);
    a.addEventListener('click', () => metric('click', item.id), { once: true });
    return a;
  }

  function showPass() {
    if (!cards.length || !visible(canvasRef)) return;
    const item = cards[index++ % cards.length];
    const card = cardFor(item, 0, true);
    layer.replaceChildren(card);
    metric('impression', item.id);
    setTimeout(() => { if (card.isConnected) card.remove(); }, 18000);
  }

  async function refresh() {
    try {
      const response = await fetch(`${hub}/api/sponsors/feed?scope=game`, { mode: 'cors', cache: 'no-store' });
      if (!response.ok) return;
      const payload = await response.json();
      const rows = Array.isArray(payload.rows) ? payload.rows.slice() : [];
      for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
      const picks = rows.slice(0, mode === 'limited' ? limit : 1);
      const loaded = (await Promise.all(picks.map(loadCampaign))).filter(Boolean);
      cards = loaded;
      index = 0;
      if (!layer) return;
      layer.replaceChildren();
      if (mode === 'limited') {
        cards.slice(0, limit).forEach((item, slot) => {
          layer.append(cardFor(item, slot));
          metric('impression', item.id);
        });
      } else if (cards.length) showPass();
    } catch { /* No active inventory or temporary network issue: show no ad. */ }
  }

  function mount() {
    if (mounted || !app) return;
    let canvas;
    try { canvas = document.querySelector(selector); } catch { return; }
    if (!canvas) return;
    host = canvas.parentElement || document.body;
    if (!visible(canvas)) return;
    canvasRef = canvas;
    mounted = true;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    layer = document.createElement('div');
    layer.className = 'balagan-world-ads';
    layer.dataset.app = app;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    host.append(layer);
    wasVisible = true;
    refresh();
    refreshTimer = setInterval(refresh, 60000);
    visibilityTimer = setInterval(() => {
      const nowVisible = visible(canvasRef);
      if (layer) layer.hidden = !nowVisible;
      if (nowVisible && !wasVisible) refresh();
      wasVisible = nowVisible;
    }, 1200);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  const observer = new MutationObserver(() => { if (!mounted) mount(); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  mount();
  if (!mounted) mountTimer = setInterval(() => { mount(); if (mounted) clearInterval(mountTimer); }, 750);
  window.addEventListener('pagehide', () => {
    observer.disconnect();
    clearInterval(mountTimer);
    clearInterval(visibilityTimer);
    clearInterval(refreshTimer);
    layer?.remove();
  }, { once: true });
})();
