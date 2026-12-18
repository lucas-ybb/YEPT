/* Trang thư mời công khai /invite/:code */
(function () {
  'use strict';
  const app = document.getElementById('app');
  const code = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let data = null, busy = false, editing = false;
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = { check: svg('<path d="M20 6L9 17l-5-5"/>'), x: svg('<path d="M18 6L6 18M6 6l12 12"/>'), refresh: svg('<path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/>') };

  function toast(msg, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function eventParts(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return null;
    const f = (o) => new Intl.DateTimeFormat('vi-VN', Object.assign({ timeZone: 'Asia/Ho_Chi_Minh' }, o)).format(d);
    return { weekday: f({ weekday: 'long' }), day: f({ day: '2-digit' }), month: f({ month: 'numeric' }), year: f({ year: 'numeric' }), time: f({ hour: '2-digit', minute: '2-digit', hour12: false }) };
  }

  function confirmBlock(g) {
    const st = g.status;
    if (st === 'PENDING' || editing) {
      return `<h2>Xác nhận tham dự</h2><p class="sub">Vui lòng phản hồi để ban tổ chức chuẩn bị chu đáo.</p>
        <div class="actions"><button class="btn gold" data-s="ACCEPTED" ${busy ? 'disabled' : ''}>${I.check}Tôi sẽ tham dự</button><button class="btn" data-s="REJECT" ${busy ? 'disabled' : ''}>${I.x}Không thể tham dự</button></div>`;
    }
    if (st === 'ACCEPTED') {
      return `<div class="tick">${I.check}</div><h2>Đã xác nhận tham dự</h2>
        <p class="sub">Rất mong sự góp mặt của quý khách để buổi tiệc thêm trọn vẹn và đáng nhớ.</p>
        <div class="sec"><h3>Mã QR check-in</h3><div class="qr"><img alt="Mã QR check-in của bạn" width="210" height="210" src="/api/public/qr/${encodeURIComponent(g.invite_code)}.svg"></div>
        <div class="sub" style="font-size:13px">${g.check_in === 'CHECKED_IN' ? 'Bạn đã check-in' : 'Xuất trình mã này khi đến sự kiện'}</div></div>
        <div class="actions"><button class="btn" id="change">${I.refresh}Tôi muốn thay đổi lựa chọn</button></div>`;
    }
    return `<div class="tick no">${I.x}</div><h2>Đã từ chối tham gia</h2><p class="sub">Cảm ơn bạn đã phản hồi. Chúng tôi rất tiếc vì bạn không thể tham dự sự kiện này.</p>
      <div class="actions"><button class="btn" id="change">${I.refresh}Tôi muốn thay đổi lựa chọn</button></div>`;
  }

  function render() {
    const { guest: g, event: e } = data, p = eventParts(e.datetime);
    const name = [g.salutation, g.full_name].filter(Boolean).join(' ');
    document.title = `Thư mời · ${e.name}`;
    app.innerHTML = `
      <div class="company">${esc(e.company)}</div>
      <div class="kicker">Trân trọng kính mời</div>
      <div class="line"></div>
      <div class="guest">${esc(name)}</div>
      <div class="sub">${esc(g.guest_role)}${g.guest_role && g.organization ? ' – ' : ''}${esc(g.organization)}</div>
      <div class="line"></div>
      <div class="event"><div class="sub">Tham dự</div><h1>${esc(e.name)}</h1>
        ${e.slogan ? `<div class="slogan">${esc(e.slogan)}${e.tagline ? `<em>${esc(e.tagline)}</em>` : ''}</div>` : ''}</div>
      ${p ? `<div class="when"><div><span class="big" style="font-size:22px;text-transform:capitalize">${esc(p.weekday)}</span><span class="lbl">${esc(p.time)}</span></div>
        <div><span class="big">${esc(p.day)}</span><span class="lbl">Tháng ${esc(p.month)} · ${esc(p.year)}</span></div></div>` : ''}
      <div class="count" id="count" aria-live="off"></div>
      <div class="addr"><h3>Địa chỉ</h3><div>${esc(e.location)}</div></div>
      ${e.mapEmbed ? `<div class="map"><iframe src="${esc(e.mapEmbed)}" title="Bản đồ địa điểm" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="map"></iframe></div>` : ''}
      <div class="card" id="confirm" aria-live="polite">${confirmBlock(g)}</div>
      <div class="line"></div>
      <div class="sec"><h3 style="margin-top:30px">Chương trình</h3><div class="sched">${(e.schedule || []).map((s) => `<div class="it"><div class="tm">${esc(s.time)}</div><div>${esc(s.title)}</div></div>`).join('')}</div></div>
      ${e.contact ? `<div class="foot">Cần hỗ trợ? Liên hệ ${esc(e.contact)}</div>` : ''}
      <div class="foot">© ${new Date().getFullYear()} ${esc(e.company)}</div>`;
    app.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => submit(b.dataset.s)));
    const ch = document.getElementById('change'); if (ch) ch.onclick = () => { editing = true; render(); };
    if (g.status === 'ACCEPTED' && !editing) burst();
    tickCount(); stickyCta();
  }

  let cdTimer = null;
  function tickCount() {
    clearInterval(cdTimer);
    const el = document.getElementById('count'); if (!el) return;
    const target = new Date(data.event.datetime).getTime();
    const paint = () => {
      const ms = target - Date.now();
      if (isNaN(ms) || ms <= 0) { el.innerHTML = ''; clearInterval(cdTimer); return; }
      const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3);
      const cell = (v, l) => `<div><b>${String(v).padStart(2, '0')}</b><span>${l}</span></div>`;
      el.innerHTML = `<div class="cd-title">Sự kiện bắt đầu sau</div><div class="cd">${cell(d, 'Ngày')}${cell(h, 'Giờ')}${cell(m, 'Phút')}${cell(s, 'Giây')}</div>`;
    };
    paint(); cdTimer = setInterval(paint, 1000);
  }

  function stickyCta() {
    const old = document.getElementById('sticky'); if (old) old.remove();
    if (data.guest.status !== 'PENDING' && !editing) return;
    const bar = document.createElement('div');
    bar.id = 'sticky'; bar.className = 'sticky-cta';
    bar.innerHTML = '<button class="btn gold" type="button">Xác nhận tham dự</button>';
    bar.firstChild.onclick = () => document.getElementById('confirm').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    document.body.appendChild(bar);
    const c = document.getElementById('confirm');
    if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => bar.classList.toggle('hide', e.isIntersecting)).observe(c);
  }

  async function submit(status) {
    if (busy) return;
    busy = true; render();
    try {
      const res = await fetch(`/api/public/invite/${encodeURIComponent(code)}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      if (!res.ok) throw new Error();
      data.guest.status = status; editing = false;
      toast(status === 'ACCEPTED' ? 'Đã ghi nhận: bạn sẽ tham dự' : 'Đã ghi nhận phản hồi của bạn');
    } catch (e) { toast('Có lỗi xảy ra, vui lòng thử lại', 'err'); }
    busy = false; render();
  }

  async function load() {
    try {
      const res = await fetch(`/api/public/invite/${encodeURIComponent(code)}`);
      if (res.status === 404) { app.innerHTML = '<div class="err"><h1>404</h1><p class="sub">Thư mời không tồn tại hoặc đã bị thu hồi.</p></div>'; return; }
      if (!res.ok) throw new Error();
      data = await res.json(); render(); fireworks();
    } catch (e) { app.innerHTML = '<div class="err"><p class="sub">Không thể tải thư mời. Vui lòng thử lại.</p></div>'; }
  }

  // ---------- pháo hoa nhẹ ----------
  const cv = document.getElementById('fx'), cx = cv.getContext('2d');
  let W, H, parts = [], running = false;
  function size() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
  addEventListener('resize', size); size();
  function explode(x, y, n) {
    const hue = [45, 280, 200, 330][Math.floor(Math.random() * 4)];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * 4 + 1;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, h: hue + Math.random() * 30 });
    }
    if (!running) { running = true; requestAnimationFrame(loop); }
  }
  function loop() {
    cx.clearRect(0, 0, W, H);
    parts = parts.filter((p) => p.life > 0.02);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.045; p.vx *= 0.985; p.life -= 0.012;
      cx.fillStyle = `hsla(${p.h},90%,65%,${p.life})`;
      cx.beginPath(); cx.arc(p.x, p.y, 2, 0, 7); cx.fill();
    }
    if (parts.length) requestAnimationFrame(loop); else running = false;
  }
  function fireworks() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let n = 0;
    const iv = setInterval(() => { explode(Math.random() * W, Math.random() * H * 0.5 + 40, 40); if (++n > 4) clearInterval(iv); }, 700);
  }
  const burst = () => explode(W / 2, H / 2, 90);

  load();
})();
