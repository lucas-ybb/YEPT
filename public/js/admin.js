/* YEP Guest Manager – Admin SPA (vanilla JS, không cần build) */
(function () {
  'use strict';
  const t = (k, v) => I18N.t(k, v);
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const root = document.getElementById('root');

  const ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7"/><path d="M18 14.3c2 .7 3.5 2.6 3.5 5.7"/>',
    upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
    check: '<path d="M20 6L9 17l-5-5"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>',
    link: '<path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    moon: '<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>', menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    chevl: '<path d="M15 18l-6-6 6-6"/>', chevr: '<path d="M9 18l6-6-6-6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    download: '<path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/>', refresh: '<path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/>',
    star: '<path d="M12 2l3 6.9 7.5.7-5.7 5 1.7 7.4L12 18l-6.5 4 1.7-7.4L1.5 9.6 9 8.9z"/>', file: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/>',
  };
  const ic = (n, extra = '') => `<svg class="i ${extra}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  // ---------- helpers ----------
  async function api(path, opts = {}) {
    const init = { credentials: 'same-origin', method: opts.method || 'GET', headers: {} };
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch('/api' + path, init);
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-json */ }
    if (res.status === 401 && !path.startsWith('/auth/')) { state.user = null; render(); throw Object.assign(new Error('UNAUTHENTICATED'), { status: 401 }); }
    if (!res.ok) throw Object.assign(new Error((data && (data.message || data.error)) || 'ERROR'), { status: res.status, data });
    return data;
  }
  function toast(msg, type = 'ok') {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.setAttribute('role', type === 'err' ? 'alert' : 'status');
    el.innerHTML = `${ic(type === 'err' ? 'alert' : 'check')}<div>${esc(msg)}</div>`;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = '.3s'; setTimeout(() => el.remove(), 300); }, 3800);
  }
  const errText = (e) => (e.data && e.data.message) || t('error_generic');
  const fmtNum = (n) => new Intl.NumberFormat(I18N.lang === 'vi' ? 'vi-VN' : 'en-US').format(n ?? 0);
  const initials = (n) => (String(n).trim().split(/\s+/).slice(-2).map((w) => w[0]).join('') || '?').toUpperCase();
  function debounce(fn, ms = 300) { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; }
  function openModal(html, { size = '', onClose } = {}) {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
    ov.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    return { el: ov, close };
  }
  function confirmBox(title, body, okLabel, danger) {
    return new Promise((resolve) => {
      let settled = false;
      const m = openModal(`<div class="modal-h"><h3>${esc(title)}</h3></div><div class="modal-b">${body}</div>
        <div class="modal-f"><button class="btn" data-close>${t('cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}" id="ok">${esc(okLabel)}</button></div>`,
        { size: 'sm', onClose: () => { if (!settled) resolve(false); } });
      $('#ok', m.el).onclick = () => { settled = true; resolve(true); m.close(); };
    });
  }
  const badge = (cls, label) => `<span class="badge ${cls}">${esc(label)}</span>`;
  const statusBadge = (s) => badge({ ACCEPTED: 'b-ok', PENDING: 'b-warn', REJECT: 'b-err' }[s] || 'b-mute', t(s));
  const checkBadge = (s) => badge(s === 'CHECKED_IN' ? 'b-info' : 'b-mute', t(s));
  const mailBadge = (g) => !g.email ? badge('b-mute', t('NO_EMAIL'))
    : badge({ SENT: 'b-ok', FAILED: 'b-err', QUEUED: 'b-warn', SENDING: 'b-warn', NOT_SENT: 'b-mute' }[g.email_status], t(g.email_status));

  // ---------- state ----------
  const state = {
    user: null, booted: false, meta: { organizations: [], mail: {} }, route: 'dashboard', authMode: 'login',
    guests: { page: 1, perPage: 10, q: '', status: '', check_in: '', email_status: '', organization: '', data: null, selected: new Set() },
    import: { step: 1, file: null, preview: null, result: null, autoSend: true },
    progressTimer: null,
  };

  // ---------- boot ----------
  async function boot() {
    const me = await api('/auth/me');
    state.user = me.user; state.allowRegister = me.allowRegister; state.mailDriver = me.mailDriver; state.appUrl = me.appUrl;
    state.booted = true;
    render();
  }
  function routeFromHash() {
    const h = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    state.route = ['dashboard', 'guests', 'import'].includes(h) ? h : 'dashboard';
  }
  window.addEventListener('hashchange', () => { routeFromHash(); if (state.user && $('#view')) renderMain(); });

  function render() {
    if (!state.booted) { root.innerHTML = ''; return; }
    if (!state.user) return renderAuth();
    routeFromHash();
    root.innerHTML = `
    <div class="app">
      <aside class="sidebar" id="sidebar">
        <div class="brand"><div class="logo">${ic('star')}</div><div>YEP Manager<small>Hachitech · 2026</small></div></div>
        <nav class="nav" id="nav"></nav>
        <div class="side-foot">
          <div class="note" style="font-size:12px">${t('mail_driver')}: <b>${esc(state.mailDriver.toUpperCase())}</b></div>
          <div class="userbox"><div class="avatar">${esc(initials(state.user.name))}</div><div style="min-width:0"><div class="nm">${esc(state.user.name)}</div><div class="em">${esc(state.user.email)}</div></div></div>
          <button class="btn" id="logout">${ic('logout')}${t('logout')}</button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="btn icon burger" id="burger" aria-label="Menu" aria-expanded="false">${ic('menu')}</button>
          <h1 id="title"></h1><span class="sp"></span>
          <button class="btn sm" id="lang" title="${t('language')}">${I18N.lang === 'vi' ? 'VI' : 'EN'}</button>
          <button class="btn sm icon" id="theme" title="${t('theme')}">${ic('moon')}</button>
        </header>
        <main class="content" id="view" tabindex="-1"></main>
      </div>
    </div>`;
    $('#burger').onclick = (e) => { const o = $('#sidebar').classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', o); };
    $('#sidebar').addEventListener('click', (e) => { if (e.target.closest('a')) $('#sidebar').classList.remove('open'); });
    $('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); state.user = null; render(); };
    $('#lang').onclick = () => { I18N.set(I18N.lang === 'vi' ? 'en' : 'vi'); document.documentElement.lang = I18N.lang; render(); };
    $('#theme').onclick = () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next; try { localStorage.setItem('theme', next); } catch (e) { /* ignore */ }
    };
    api('/admin/meta').then((m) => { state.meta = m; if (state.route === 'guests') viewGuests(); }).catch(() => {});
    renderMain();
    startProgressWatch();
  }

  function renderMain() {
    const nav = [['dashboard', 'home'], ['guests', 'users'], ['import', 'upload']];
    $('#nav').innerHTML = nav.map(([r, i]) => `<a href="#/${r}" class="${state.route === r ? 'active' : ''}">${ic(i)}${t(r)}</a>`).join('');
    $('#title').textContent = t(state.route);
    document.title = t(state.route) + ' · YEP';
    ({ dashboard: viewDashboard, guests: viewGuests, import: viewImport }[state.route])();
  }

  // ---------- Auth ----------
  function renderAuth() {
    const reg = state.authMode === 'register';
    root.innerHTML = `
    <div class="auth">
      <div class="auth-art"><div class="brand" style="color:#fff"><div class="logo">${ic('star')}</div>YEP Manager</div>
        <h2>Year End Party<br>Guest Manager</h2><p>Quản lý khách mời, gửi thư mời, theo dõi xác nhận &amp; check-in trong một nơi.</p>
        <ul><li>${ic('check')}Import Excel / CSV / JSON</li><li>${ic('check')}Gửi email từng người hoặc hàng loạt</li><li>${ic('check')}Thống kê RSVP, check-in, hậu cần</li></ul></div>
      <div class="auth-form"><form class="auth-card" id="authf" novalidate>
        <h1>${reg ? t('register') : t('login')}</h1>
        ${reg ? `<div class="field"><label for="a-name">${t('name')}</label><input class="inp" id="a-name" name="name" required autocomplete="name"></div>` : ''}
        <div class="field"><label for="a-email">${t('email')}</label><input class="inp" id="a-email" type="email" name="email" required autocomplete="username"></div>
        <div class="field"><label for="a-pass">${t('password')}</label><input class="inp" id="a-pass" type="password" name="password" required autocomplete="${reg ? 'new-password' : 'current-password'}"></div>
        ${reg ? `<div class="field"><label for="a-pass2">${t('password_confirm')}</label><input class="inp" id="a-pass2" type="password" name="password_confirmation" required autocomplete="new-password"></div>` : ''}
        <div class="err-msg" id="autherr" role="alert"></div>
        <button class="btn primary" style="justify-content:center;padding:12px" type="submit">${reg ? t('register') : t('login')}</button>
        ${state.allowRegister ? `<div style="text-align:center;color:var(--muted)">${reg ? t('have_account') : t('no_account')} <a href="#" id="switch">${reg ? t('login') : t('register')}</a></div>` : ''}
        <div style="text-align:center"><a href="#" id="lang2" style="color:var(--muted);font-size:12px">${I18N.lang === 'vi' ? 'English' : 'Tiếng Việt'}</a></div>
      </form></div>
    </div>`;
    const sw = $('#switch'); if (sw) sw.onclick = (e) => { e.preventDefault(); state.authMode = reg ? 'login' : 'register'; renderAuth(); };
    $('#lang2').onclick = (e) => { e.preventDefault(); I18N.set(I18N.lang === 'vi' ? 'en' : 'vi'); renderAuth(); };
    $('#authf').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const r = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body });
        state.user = r.user; location.hash = '#/dashboard'; render();
      } catch (err) {
        const d = err.data;
        $('#autherr').textContent = d && d.error === 'TOO_MANY_ATTEMPTS' ? t('too_many')
          : d && d.details && d.details[0] ? t(d.details[0].message) : err.status === 401 ? t('invalid_credentials') : t('error_generic');
        btn.disabled = false;
      }
    };
  }

  // ---------- Dashboard ----------
  const COLORS = { ok: '#10b981', warn: '#f59e0b', err: '#ef4444', info: '#0ea5e9', primary: '#6366f1', mute: '#cbd0e6' };
  function donut(parts, centerTop, centerBottom) {
    const total = parts.reduce((a, p) => a + p.v, 0);
    const segs = parts.map((p) => `<i style="width:${total ? (p.v / total) * 100 : 0}%;background:${p.c}" title="${esc(p.l)}: ${p.v}"></i>`).join('');
    return `<div class="meter" role="img" aria-label="${esc(centerBottom)}: ${esc(centerTop)}"><div class="meter-top"><span class="meter-v">${esc(centerTop)}</span><span class="meter-l">${esc(centerBottom)}</span></div>
      <div class="bar bar-lg">${segs}</div></div>`;
  }
  const legend = (parts, total) => `<div class="legend" style="flex-direction:column;gap:8px;margin:0">${parts.map((p) =>
    `<div><span class="dot" style="background:${p.c}"></span>${esc(p.l)}: <b>${fmtNum(p.v)}</b> <span>(${total ? Math.round((p.v / total) * 1000) / 10 : 0}%)</span></div>`).join('')}</div>`;
  function groupTable(title, rows) {
    const body = rows.length ? rows.map((r) => {
      const tot = r.total || 1;
      return `<div class="rowline"><div class="nm" title="${esc(r.name || t('unspecified'))}">${esc(r.name || t('unspecified'))}</div>
        <div class="bar" title="${t('ACCEPTED')} ${r.accepted} · ${t('PENDING')} ${r.pending} · ${t('REJECT')} ${r.reject}">
          <i style="width:${(r.accepted / tot) * 100}%;background:${COLORS.ok}"></i><i style="width:${(r.pending / tot) * 100}%;background:${COLORS.warn}"></i><i style="width:${(r.reject / tot) * 100}%;background:${COLORS.err}"></i></div>
        <div class="n"><b style="color:var(--text)">${r.accepted}</b>/${r.total}</div></div>`;
    }).join('') : `<div class="empty">${t('no_data')}</div>`;
    return `<div class="card"><div class="card-h"><h3>${title}</h3><span class="sub">${t('accepted')} / ${t('total')}</span></div><div class="card-b">${body}</div></div>`;
  }
  async function viewDashboard() {
    const view = $('#view');
    view.innerHTML = `<div class="grid g4">${'<div class="skeleton" style="height:96px"></div>'.repeat(4)}</div>`;
    let s;
    try { s = await api('/admin/stats'); } catch (e) { return; }
    if (state.route !== 'dashboard') return;
    const r = s.rsvp, c = s.checkIn, m = s.email;
    const stat = (cls, icon, v, l, p) => `<div class="card stat"><div class="ic ${cls}">${ic(icon)}</div><div><div class="v">${fmtNum(v)}</div><div class="l">${l}</div>${p ? `<div class="p">${p}</div>` : ''}</div></div>`;
    const rsvpParts = [{ l: t('accepted'), v: r.accepted.count, c: COLORS.ok }, { l: t('pending'), v: r.pending.count, c: COLORS.warn }, { l: t('reject'), v: r.reject.count, c: COLORS.err }];
    const viewParts = [{ l: t('viewed_pending'), v: s.view.pending, c: COLORS.warn }, { l: t('viewed_responded'), v: s.view.responded, c: COLORS.ok }, { l: t('unseen'), v: s.view.unseen, c: COLORS.mute }];
    const chkParts = [{ l: t('checked'), v: c.checked, c: COLORS.info }, { l: t('not_checked'), v: c.notChecked, c: COLORS.mute }];
    const mailParts = [{ l: t('SENT'), v: m.sent, c: COLORS.ok }, { l: t('FAILED'), v: m.failed, c: COLORS.err }, { l: t('QUEUED'), v: m.queued, c: COLORS.warn }, { l: t('NOT_SENT'), v: m.notSent, c: COLORS.mute }];
    const noEmail = m.noEmail ? `<div style="margin-top:10px;color:var(--muted);font-size:12.5px">${t('NO_EMAIL')}: <b>${m.noEmail}</b></div>` : '';
    const big = (color, v, l) => `<div class="stat" style="padding:0"><div><div class="v" style="color:var(${color})">${fmtNum(v)}</div><div class="l">${l}</div></div></div>`;
    view.innerHTML = `
      <div class="grid g4" style="margin-bottom:16px">
        ${stat('primary', 'users', s.total, t('total'))}
        ${stat('ok', 'check', r.accepted.count, t('accepted'), r.accepted.pct + '%')}
        ${stat('warn', 'clock', r.pending.count, t('pending'), r.pending.pct + '%')}
        ${stat('err', 'x', r.reject.count, t('reject'), r.reject.pct + '%')}
      </div>
      <div class="grid g4" style="margin-bottom:16px">
        <div class="card"><div class="card-h"><h3>${t('mail_stats')}</h3><span class="sub">${t('sent_rate')}: ${m.sentPct}%</span></div><div class="card-b"><div class="donut-wrap meter-wrap">${donut(mailParts, m.sentPct + '%', t('SENT'))}${legend(mailParts, s.total - m.noEmail)}</div>${noEmail}</div></div>
        <div class="card"><div class="card-h"><h3>${t('view_stats')}</h3><span class="sub">${t('view_rate')}: ${s.view.pct}%</span></div><div class="card-b"><div class="donut-wrap meter-wrap">${donut(viewParts, s.view.pending, t('viewed_pending'))}${legend(viewParts, s.total)}</div></div></div>
        <div class="card"><div class="card-h"><h3>${t('rsvp_stats')}</h3><span class="sub">${t('responded')}: ${r.responded.pct}%</span></div><div class="card-b"><div class="donut-wrap meter-wrap">${donut(rsvpParts, r.responded.pct + '%', t('responded'))}${legend(rsvpParts, s.total)}</div></div></div>
        <div class="card"><div class="card-h"><h3>${t('checkin_stats')}</h3><span class="sub">${t('accepted')}: ${c.acceptedChecked}/${c.acceptedChecked + c.acceptedNotChecked}</span></div><div class="card-b"><div class="donut-wrap meter-wrap">${donut(chkParts, c.pct + '%', t('checkin'))}${legend(chkParts, s.total)}</div></div></div>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${ic('star')} ${t('logistics')}</h3><span class="sub">${t('logistics_hint')}</span></div>
        <div class="card-b"><div class="grid g3">${big('--ok', r.accepted.count, t('confirmed_seats'))}${big('--warn', r.accepted.count + r.pending.count, t('max_seats'))}${big('--info', c.checked, t('checked'))}</div></div></div>
      <div class="grid g3">${groupTable(t('by_org'), s.byOrganization)}${groupTable(t('by_dept'), s.byDepartment)}${groupTable(t('by_role'), s.byRole)}</div>`;
  }

  // ---------- Guests ----------
  const FILTER_KEYS = ['q', 'status', 'check_in', 'email_status', 'organization'];
  function filterQS() {
    const g = state.guests, qs = new URLSearchParams();
    FILTER_KEYS.forEach((k) => { if (g[k]) qs.set(k, g[k]); });
    return qs;
  }
  async function loadGuests() {
    const g = state.guests, qs = filterQS();
    qs.set('page', g.page); qs.set('perPage', g.perPage);
    g.data = await api('/admin/guests?' + qs);
    return g.data;
  }
  function viewGuests() {
    const g = state.guests;
    const opt = (v, l, sel) => `<option value="${esc(v)}" ${sel === v ? 'selected' : ''}>${esc(l)}</option>`;
    $('#view').innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div class="search">${ic('search')}<input class="inp" id="q" aria-label="${esc(t('search'))}" placeholder="${esc(t('search'))}" value="${esc(g.q)}"></div>
        <select class="inp" id="f-status" aria-label="${t('status')}">${opt('', t('all_status'), g.status)}${['PENDING', 'ACCEPTED', 'REJECT'].map((s) => opt(s, t(s), g.status)).join('')}</select>
        <select class="inp" id="f-check" aria-label="${t('checkin')}">${opt('', t('all_checkin'), g.check_in)}${['NOT_CHECKED_IN', 'CHECKED_IN'].map((s) => opt(s, t(s), g.check_in)).join('')}</select>
        <select class="inp" id="f-mail" aria-label="Email">${opt('', t('all_email'), g.email_status)}${['NOT_SENT', 'QUEUED', 'SENT', 'FAILED', 'NO_EMAIL'].map((s) => opt(s, t(s), g.email_status)).join('')}</select>
        <select class="inp" id="f-org" aria-label="${t('organization')}">${opt('', t('all_org'), g.organization)}${(state.meta.organizations || []).map((o) => opt(o, o, g.organization)).join('')}</select>
      </div>
      <div class="toolbar" style="padding-top:0">
        <button class="btn primary" id="add">${ic('plus')}${t('add_guest')}</button>
        <button class="btn cta" id="bulk">${ic('send')}${t('mail_menu')}</button>
        <a class="btn" id="export" href="#">${ic('download')}${t('export')}</a>
        <button class="btn ghost icon" id="reload" title="${t('refresh')}">${ic('refresh')}</button>
        <span style="flex:1"></span><span id="selinfo" style="color:var(--muted)"></span>
      </div>
      <div class="tbl-wrap" id="tbl"><div class="empty"><span class="spin"></span></div></div>
      <div class="pager" id="pager"></div>
    </div>`;
    $('#q').oninput = debounce(() => { g.q = $('#q').value; g.page = 1; refreshTable(); });
    [['#f-status', 'status'], ['#f-check', 'check_in'], ['#f-mail', 'email_status'], ['#f-org', 'organization']].forEach(([sel, k]) => { $(sel).onchange = (e) => { g[k] = e.target.value; g.page = 1; refreshTable(); }; });
    $('#add').onclick = () => guestForm();
    $('#bulk').onclick = () => bulkMailDialog();
    $('#reload').onclick = () => refreshTable();
    $('#export').onclick = (e) => { e.preventDefault(); location.href = '/api/admin/guests/export?' + filterQS(); };
    refreshTable();
  }

  async function refreshTable() {
    const g = state.guests;
    try { await loadGuests(); } catch (e) { return; }
    const d = g.data, tbl = $('#tbl');
    if (!tbl) return;
    if (!d.items.length && d.page > 1) { g.page = d.lastPage; return refreshTable(); }
    if (!d.items.length) tbl.innerHTML = `<div class="empty">${ic('users')}<p>${t('no_data')}</p></div>`;
    else tbl.innerHTML = `<table class="tbl"><thead><tr>
      <th style="width:36px"><input type="checkbox" class="chk" id="all" aria-label="Select all"></th><th>${t('full_name')}</th><th>${t('role')}</th><th>${t('organization')}</th><th>${t('status')}</th><th>${t('checkin')}</th><th>Email</th><th style="text-align:right">${t('actions')}</th></tr></thead><tbody>
      ${d.items.map((x) => `<tr data-id="${x.id}">
        <td><input type="checkbox" class="chk sel" aria-label="${esc(x.full_name)}" value="${x.id}" ${g.selected.has(x.id) ? 'checked' : ''}></td>
        <td><div class="who"><div class="avatar">${esc(initials(x.full_name))}</div><div><b>${esc((x.salutation ? x.salutation + '. ' : '') + x.full_name)}</b><small>${esc(x.email || '—')}${x.phone ? ' · ' + esc(x.phone) : ''}</small></div></div></td>
        <td>${esc(x.guest_role || '—')}<br><small style="color:var(--muted)">${esc(x.department)}</small></td>
        <td>${esc(x.organization || '—')}</td>
        <td>${statusBadge(x.status)}</td>
        <td><button class="btn sm ghost" data-act="checkin" title="${t('checkin_toggle')}" style="padding:2px 4px;border:0">${checkBadge(x.check_in)}</button></td>
        <td>${mailBadge(x)}${x.email_status === 'FAILED' && x.email_error ? `<br><small style="color:var(--err)" title="${esc(x.email_error)}">${esc(x.email_error.slice(0, 40))}</small>` : ''}</td>
        <td><div class="acts">
          <button class="btn sm icon" data-act="mail" title="${x.email ? t('send_one') : t('NO_EMAIL')}" ${x.email ? '' : 'disabled'}>${ic('send')}</button>
          <button class="btn sm icon" data-act="share" title="${t('share')}">${ic('link')}</button>
          <button class="btn sm icon" data-act="edit" title="${t('edit')}">${ic('edit')}</button>
          <button class="btn sm icon danger" data-act="del" title="${t('delete')}">${ic('trash')}</button></div></td></tr>`).join('')}
      </tbody></table>`;
    const from = d.total ? (d.page - 1) * d.perPage + 1 : 0, to = Math.min(d.total, d.page * d.perPage);
    $('#pager').innerHTML = `<span>${t('showing', { from, to, total: d.total })}</span><span class="sp"></span>
      <label>${t('rows_per_page')} <select class="inp" id="pp" style="width:auto;display:inline-block;padding:5px 8px">${[10, 25, 50, 100].map((n) => `<option ${n === d.perPage ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <button class="btn sm icon" id="prev" aria-label="Previous" ${d.page <= 1 ? 'disabled' : ''}>${ic('chevl')}</button><b>${d.page} / ${d.lastPage}</b><button class="btn sm icon" id="next" aria-label="Next" ${d.page >= d.lastPage ? 'disabled' : ''}>${ic('chevr')}</button>`;
    $('#pp').onchange = (e) => { g.perPage = +e.target.value; g.page = 1; refreshTable(); };
    $('#prev').onclick = () => { g.page--; refreshTable(); };
    $('#next').onclick = () => { g.page++; refreshTable(); };
    updateSelInfo();
    const all = $('#all');
    if (all) {
      all.checked = d.items.every((x) => g.selected.has(x.id));
      all.onchange = () => { d.items.forEach((x) => (all.checked ? g.selected.add(x.id) : g.selected.delete(x.id))); refreshTable(); };
    }
    tbl.querySelectorAll('.sel').forEach((cb) => {
      cb.onchange = () => { cb.checked ? g.selected.add(+cb.value) : g.selected.delete(+cb.value); updateSelInfo(); const a = $('#all'); if (a) a.checked = d.items.every((x) => g.selected.has(x.id)); };
    });
    tbl.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => rowAction(b.dataset.act, d.items.find((x) => x.id === +b.closest('tr').dataset.id), b); });
  }
  function updateSelInfo() { const n = state.guests.selected.size, el = $('#selinfo'); if (el) el.textContent = n ? `${n} ${t('selected')}` : ''; }

  async function rowAction(act, guest, btn) {
    if (btn) btn.disabled = true;
    try {
      if (act === 'edit') return guestForm(guest);
      if (act === 'share') return shareDialog(guest);
      if (act === 'checkin') { await api(`/admin/guests/${guest.id}/check-in`, { method: 'POST', body: {} }); toast(t('saved')); return refreshTable(); }
      if (act === 'mail') {
        const r = await api(`/admin/guests/${guest.id}/send-email`, { method: 'POST' });
        toast(t('queued_n', { n: r.queued }) + (r.queued ? '' : ' (' + t('SENDING') + '…)'), r.queued ? 'ok' : 'warn'); startProgressWatch(); return refreshTable();
      }
      if (act === 'del') {
        if (!(await confirmBox(t('delete'), `<p>${esc(t('delete_confirm', { name: guest.full_name }))}</p>`, t('delete'), true))) return;
        await api(`/admin/guests/${guest.id}`, { method: 'DELETE' }); state.guests.selected.delete(guest.id); toast(t('deleted')); refreshTable();
      }
    } catch (e) { toast(errText(e), 'err'); if (btn) btn.disabled = false; }
  }

  function guestForm(guest) {
    const edit = !!guest, v = guest || { status: 'PENDING', check_in: 'NOT_CHECKED_IN', salutation: '' };
    const f = (name, label, o = {}) => `<div class="field ${o.full ? 'full' : ''}"><label for="gf-${name}">${label}${o.req ? ' <span class="req">*</span>' : ''}</label>
      ${o.type === 'textarea' ? `<textarea class="inp" id="gf-${name}" name="${name}" rows="3">${esc(v[name] ?? '')}</textarea>` : o.opts ? `<select class="inp" id="gf-${name}" name="${name}">${o.opts.map(([k, l]) => `<option value="${k}" ${v[name] === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
        : `<input class="inp" id="gf-${name}" name="${name}" type="${o.type || 'text'}" value="${esc(v[name] ?? '')}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>`}<div class="err-msg" data-err="${name}" role="alert"></div></div>`;
    const m = openModal(`<form id="gf" novalidate><div class="modal-h"><h3>${edit ? t('edit_guest') : t('add_guest')}</h3><button type="button" class="btn icon ghost" data-close>${ic('x')}</button></div>
      <div class="modal-b"><div class="form-grid">
        ${f('full_name', t('full_name'), { req: 1, full: 1 })}
        ${f('salutation', t('salutation'), { ph: 'Anh / Chị / Mr / Mrs' })}${f('guest_role', t('role'), { ph: 'CEO, Manager…' })}
        ${f('organization', t('organization'))}${f('department', t('department'))}
        ${f('email', t('email'), { type: 'email' })}${f('phone', t('phone'))}
        ${f('status', t('status'), { opts: ['PENDING', 'ACCEPTED', 'REJECT'].map((s) => [s, t(s)]) })}${f('check_in', t('checkin'), { opts: ['NOT_CHECKED_IN', 'CHECKED_IN'].map((s) => [s, t(s)]) })}
        ${f('content', t('content'), { type: 'textarea', full: 1 })}
        ${edit ? '' : `<label class="full" style="display:flex;gap:8px;align-items:center"><input type="checkbox" class="chk" name="sendEmail" checked> ${t('new_guest_mail')}</label>`}
      </div></div>
      <div class="modal-f"><button type="button" class="btn" data-close>${t('cancel')}</button><button class="btn primary" type="submit">${t('save')}</button></div></form>`);
    $('#gf', m.el).onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), body = Object.fromEntries(fd);
      body.sendEmail = fd.has('sendEmail');
      m.el.querySelectorAll('[data-err]').forEach((x) => (x.textContent = ''));
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await api(edit ? `/admin/guests/${guest.id}` : '/admin/guests', { method: edit ? 'PUT' : 'POST', body });
        m.close(); toast(t('saved')); if (!edit && body.sendEmail && body.email) startProgressWatch(); refreshTable();
        api('/admin/meta').then((x) => { state.meta = x; }).catch(() => {});
      } catch (err) {
        btn.disabled = false;
        const det = err.data && err.data.details;
        if (det) det.forEach((d) => { const el = m.el.querySelector(`[data-err="${d.field}"]`); if (el) el.textContent = t(d.message); });
        else toast(errText(err), 'err');
      }
    };
    setTimeout(() => $('[name=full_name]', m.el).focus(), 50);
  }

  function shareDialog(g) {
    const url = `${state.appUrl}/invite/${g.invite_code}`;
    const m = openModal(`<div class="modal-h"><h3>${t('share_title')}</h3><button class="btn icon ghost" data-close>${ic('x')}</button></div>
      <div class="modal-b"><div style="display:flex;gap:20px;flex-wrap:wrap;align-items:flex-start">
        <div style="flex:1;min-width:240px"><div class="field"><label>${t('link_invite')}</label><div style="display:flex;gap:8px"><input class="inp mono" readonly value="${esc(url)}" id="lnk"><button class="btn primary" id="cp">${ic('file')}${t('copy')}</button></div></div>
          <p style="margin:14px 0 0"><b>${esc(g.full_name)}</b><br><span class="mono" style="color:var(--muted)">${esc(g.invite_code)}</span></p>
          <p style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" target="_blank" rel="noopener" href="${esc(url)}">${ic('eye')}Mở thư mời</a>
          <a class="btn sm" target="_blank" rel="noopener" href="/api/admin/mail/preview/${g.id}">${ic('mail')}${t('preview_mail')}</a></p></div>
        <div style="text-align:center"><img alt="QR" width="170" height="170" src="/api/public/qr/${encodeURIComponent(g.invite_code)}.svg" style="background:#fff;border-radius:12px;padding:6px;border:1px solid var(--border)"><div style="color:var(--muted);font-size:12px">${t('qr')}</div></div></div></div>
      <div class="modal-f"><button class="btn" data-close>${t('close')}</button></div>`);
    $('#cp', m.el).onclick = async () => {
      try { await navigator.clipboard.writeText(url); } catch (e) { $('#lnk', m.el).select(); document.execCommand('copy'); }
      toast(t('copied'));
    };
  }

  // ---------- Bulk mail ----------
  function bulkMailDialog() {
    const sel = state.guests.selected.size;
    const scopes = [['unsent', t('scope_unsent')], ['all', t('scope_all')], ['pending', t('scope_pending')], ['failed', t('scope_failed')]];
    if (sel) scopes.unshift(['ids', `${t('scope_selected')} (${sel})`]);
    const m = openModal(`<div class="modal-h"><h3>${ic('send')} ${t('mail_menu')}</h3><button class="btn icon ghost" data-close>${ic('x')}</button></div>
      <div class="modal-b" style="display:grid;gap:14px">
        <div class="note">${state.mailDriver === 'log' ? t('driver_log') : t('driver_smtp')}</div>
        <div class="field"><label>${t('send_all')}</label><select class="inp" id="scope">${scopes.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" class="chk" id="resend"> ${t('resend_sent')}</label>
      </div><div class="modal-f"><button class="btn" data-close>${t('cancel')}</button><button class="btn cta" id="go">${ic('send')}${t('send_mail')}</button></div>`);
    $('#go', m.el).onclick = async () => {
      const sc = $('#scope', m.el), scope = sc.value, label = sc.selectedOptions[0].textContent, resend = $('#resend', m.el).checked;
      if (!(await confirmBox(t('bulk_confirm_title'), `<p>${esc(t('bulk_confirm_body', { scope: label }))}</p>`, t('send_mail')))) return;
      try {
        const r = await api('/admin/mail/send-bulk', { method: 'POST', body: { scope, resend, ids: scope === 'ids' ? [...state.guests.selected] : undefined } });
        m.close();
        const extra = [r.skippedNoEmail ? t('skipped_no_email', { n: r.skippedNoEmail }) : '', r.skippedAlreadySent ? t('skipped_sent', { n: r.skippedAlreadySent }) : ''].filter(Boolean).join(' · ');
        toast((r.queued ? t('queued_n', { n: r.queued }) : t('nothing_to_send')) + (extra ? ' — ' + extra : ''), r.queued ? 'ok' : 'warn');
        startProgressWatch(); refreshTable();
      } catch (e) { toast(errText(e), 'err'); }
    };
  }

  // ---------- Progress watcher ----------
  const refreshTableQuiet = debounce(() => { if ($('#tbl')) refreshTable(); }, 400);
  let progressBox = null;
  function stopWatch() { clearInterval(state.progressTimer); state.progressTimer = null; }
  function startProgressWatch() {
    if (state.progressTimer) return;
    let wasActive = false;
    const tick = async () => {
      let p;
      try { p = await api('/admin/mail/progress'); } catch (e) { stopWatch(); return; }
      if (!progressBox || !progressBox.isConnected) { progressBox = document.createElement('div'); progressBox.className = 'card prog hidden'; document.body.appendChild(progressBox); }
      const box = progressBox, b = p.batch, total = b.total || 1;
      if (p.active) {
        wasActive = true; box.classList.remove('hidden');
        box.innerHTML = `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><span class="spin" style="color:var(--primary)"></span><b>${t('progress')}</b><span style="flex:1"></span><span style="color:var(--muted)">${b.done}/${b.total}</span></div>
          <div class="bar"><i style="width:${(b.sent / total) * 100}%;background:${COLORS.ok}"></i><i style="width:${(b.failed / total) * 100}%;background:${COLORS.err}"></i></div>
          <div class="legend"><span>${t('sent_n', { n: b.sent })}</span><span>${t('failed_n', { n: b.failed })}</span><span>${t('waiting_n', { n: p.pending })}</span></div>`;
        if (state.route === 'guests') refreshTableQuiet();
      } else {
        if (wasActive) {
          box.classList.remove('hidden');
          box.innerHTML = `<div style="display:flex;align-items:center;gap:10px">${ic('check')}<b>${t('done')}</b> · ${t('sent_n', { n: b.sent })} · ${t('failed_n', { n: b.failed })}<span style="flex:1"></span><button class="btn sm" id="pc">${t('close')}</button></div>`;
          $('#pc', box).onclick = () => box.classList.add('hidden');
          setTimeout(() => box.classList.add('hidden'), 8000);
          if (state.route === 'guests') refreshTableQuiet();
          if (state.route === 'dashboard') viewDashboard();
        }
        stopWatch();
      }
    };
    tick(); state.progressTimer = setInterval(tick, 1500);
  }

  // ---------- Import ----------
  function viewImport() {
    const im = state.import, v = $('#view');
    const steps = `<div class="steps">${[t('step_upload'), t('step_preview'), t('step_done')].map((l, i) => `<div class="step ${im.step === i + 1 ? 'on' : ''}"><span class="n">${i + 1}</span>${l}</div>`).join('')}</div>`;
    if (im.step === 1) {
      v.innerHTML = `${steps}<div class="card"><div class="card-h"><h3>${t('import_title')}</h3></div><div class="card-b">
        <p style="color:var(--muted);margin-top:0">${t('import_desc')}</p>
        <label class="drop" id="drop" style="display:block"><div class="big">${ic('upload')}</div><b>${t('drop_here')}</b><div style="color:var(--muted);margin-top:4px">${t('drop_hint')}</div>
          <input type="file" id="file" accept=".xlsx,.xls,.csv,.json" hidden></label>
        <p style="display:flex;gap:10px;margin-bottom:0"><a class="btn sm" href="/api/admin/import/template.xlsx">${ic('download')}${t('download_template')} (.xlsx)</a><a class="btn sm" href="/api/admin/import/template.csv">${ic('download')}.csv</a></p></div></div>`;
      const drop = $('#drop'), input = $('#file');
      input.onchange = () => input.files[0] && doPreview(input.files[0]);
      ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) doPreview(e.dataTransfer.files[0]); });
    } else if (im.step === 2) {
      const p = im.preview, s = p.summary;
      const rowCls = { error: 'row-err', duplicate: 'row-dup', ok: '' };
      v.innerHTML = `${steps}
      <div class="grid g4" style="margin-bottom:16px">
        <div class="card stat"><div class="ic ok">${ic('check')}</div><div><div class="v">${s.ok}</div><div class="l">${t('valid_rows')}</div></div></div>
        <div class="card stat"><div class="ic err">${ic('alert')}</div><div><div class="v">${s.error}</div><div class="l">${t('error_rows')}</div></div></div>
        <div class="card stat"><div class="ic warn">${ic('users')}</div><div><div class="v">${s.duplicate}</div><div class="l">${t('dup_rows')}</div></div></div>
        <div class="card stat"><div class="ic info">${ic('mail')}</div><div><div class="v">${s.noEmail}</div><div class="l">${t('no_email_rows')}</div></div></div></div>
      <div class="card"><div class="card-h"><h3>${esc(im.file.name)}</h3><span class="sub">${s.total} ${t('row').toLowerCase()}</span></div>
        <div class="card-b" style="padding-bottom:6px">${p.unknownColumns.length ? `<div class="note" style="margin-bottom:12px">${esc(t('unknown_cols', { cols: p.unknownColumns.join(', ') }))}</div>` : ''}<p style="margin:0 0 6px;color:var(--muted)">${t('only_valid_note')}</p></div>
        <div class="tbl-wrap" style="max-height:480px"><table class="tbl"><thead><tr><th>${t('row')}</th><th></th><th>${t('full_name')}</th><th>${t('salutation')}</th><th>${t('role')}</th><th>${t('organization')}</th><th>${t('department')}</th><th>${t('email')}</th><th>${t('phone')}</th><th>${t('status')}</th></tr></thead><tbody>
        ${p.rows.map((r) => `<tr class="${rowCls[r.state]}"><td>${r.row}</td><td>${r.state === 'ok' ? badge('b-ok', 'OK') : r.state === 'duplicate' ? badge('b-warn', t('dup')) : badge('b-err', 'Lỗi')}</td>
          <td><b>${esc(r.data.full_name)}</b>${r.errors.length ? `<br><small style="color:var(--err)">${esc(r.errors.join('; '))}</small>` : ''}${r.warnings.length ? `<br><small style="color:var(--warn)">${esc(r.warnings.join('; '))}</small>` : ''}</td>
          <td>${esc(r.data.salutation)}</td><td>${esc(r.data.guest_role)}</td><td>${esc(r.data.organization)}</td><td>${esc(r.data.department)}</td><td>${esc(r.data.email)}</td><td>${esc(r.data.phone)}</td><td>${esc(r.data.status)}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="toolbar" style="border-top:1px solid var(--border)"><label style="display:flex;gap:8px;align-items:center;flex:1"><input type="checkbox" class="chk" id="auto" ${im.autoSend ? 'checked' : ''}> ${t('auto_send')}</label>
          <button class="btn" id="back">${t('back')}</button><button class="btn primary" id="go" ${s.ok ? '' : 'disabled'}>${ic('upload')}${t('do_import', { n: s.ok })}</button></div>
      </div>`;
      $('#auto').onchange = (e) => { im.autoSend = e.target.checked; };
      $('#back').onclick = () => { im.step = 1; im.preview = null; viewImport(); };
      $('#go').onclick = async (e) => {
        const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
        try {
          const okRows = p.rawRows.filter((r) => { const x = p.rows.find((y) => y.row === Number(r.__row)); return x && x.state === 'ok'; });
          im.result = await api('/admin/import/commit', { method: 'POST', body: { rows: okRows, autoSend: im.autoSend } });
          im.step = 3; viewImport(); if (im.result.mail.queued) startProgressWatch();
          api('/admin/meta').then((x) => { state.meta = x; }).catch(() => {});
        } catch (err) { toast(errText(err), 'err'); btn.disabled = false; btn.innerHTML = ic('upload') + t('do_import', { n: s.ok }); }
      };
    } else {
      const r = im.result;
      v.innerHTML = `${steps}<div class="card"><div class="card-b" style="text-align:center;padding:36px 18px"><div class="stat" style="justify-content:center"><div class="ic ok" style="width:60px;height:60px;border-radius:18px">${ic('check')}</div></div>
        <h2 style="margin:10px 0 4px">${t('import_result')}</h2>
        <p style="font-size:16px;margin:4px">${t('created_n', { n: r.created })}${r.skipped ? ' · ' + t('skipped_n', { n: r.skipped }) : ''}</p>
        ${r.mail.queued ? `<p class="note" style="display:inline-block">${t('queued_n', { n: r.mail.queued })}${r.mail.skippedNoEmail ? ' · ' + t('skipped_no_email', { n: r.mail.skippedNoEmail }) : ''}</p>` : ''}
        ${r.failures.length ? `<div style="text-align:left;max-width:640px;margin:16px auto 0"><b>${t('skipped_n', { n: r.failures.length })}:</b><ul style="color:var(--muted)">${r.failures.slice(0, 30).map((f) => `<li>${t('row')} ${f.row}${f.name ? ' (' + esc(f.name) + ')' : ''}: ${esc(f.errors.join('; '))}</li>`).join('')}</ul></div>` : ''}
        <p><a class="btn primary" href="#/guests">${ic('users')}${t('view_guests')}</a> <button class="btn" id="more">${t('import_more')}</button></p></div></div>`;
      $('#more').onclick = () => { Object.assign(im, { step: 1, file: null, preview: null, result: null }); viewImport(); };
    }
  }
  async function doPreview(file) {
    const im = state.import, fd = new FormData(); fd.append('file', file);
    const drop = $('#drop'); if (drop) drop.innerHTML = '<span class="spin" style="color:var(--primary)"></span>';
    try { im.preview = await api('/admin/import/preview', { method: 'POST', body: fd }); im.file = file; im.step = 2; viewImport(); }
    catch (e) { toast(errText(e), 'err'); viewImport(); }
  }

  new MutationObserver(() => document.querySelectorAll('button[title]:not([aria-label]),a[title]:not([aria-label])').forEach((el) => el.setAttribute('aria-label', el.title))).observe(document.body, { childList: true, subtree: true });
  document.documentElement.lang = I18N.lang;
  boot().catch(() => { root.innerHTML = '<p style="padding:24px">Cannot reach server.</p>'; });
})();
