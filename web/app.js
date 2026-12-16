/* GOST 面板 · 前端逻辑 */
'use strict';

/* ---------------- 基础 ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

// 支持访问路径前缀：/panel/ -> BASE="/panel/"
const BASE = (() => {
  let p = location.pathname;
  if (p.endsWith('/')) return p;
  return p.replace(/[^/]*$/, '');
})();

const icon = (name, cls = '') => svgOf(name, cls);

/* ---------------- 状态 ---------------- */
let state = {
  siteTitle: 'Gost-WebUI',
  version: '',
  twoFactor: false,
  challenge: '',

  view: 'overview',
  nodes: [],
  overview: null,
  system: null,
  settings: null,
  notify: null,
  subConfig: null,
  publicHost: '',
  publicHostPrivate: false,
  lastParsed: null,
  timer: null,
  sysSheetOpen: false,
  statusbar: null,
};

/* ---------------- 工具 ---------------- */
async function api(path, opts = {}) {
  // silent401：登录/二次验证接口自行处理 401，不触发全局跳登录页
  const { silent401 = false, ...init } = opts;
  const res = await fetch(BASE + path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...init,
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 401 && !silent401) {
    showLogin();
    throw new Error('未登录');
  }
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
  if (!res.ok) throw new Error((data && data.error) || `请求失败 (${res.status})`);
  return data;
}

function toast(msg, type = 'ok') {
  UI.toast(msg, type === 'err' ? 'err' : 'ok');
}

function copyText(text) {
  UI.copy(text);
}

function fmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2) + ' ' + u[i];
}
function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fmtDay(ts) {
  const d = new Date(ts * 1000);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
function fmtDuration(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分 ${sec % 60} 秒`;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- 主题（亮/暗双模） ---------------- */
function refreshThemeBtn() {
  const t = document.documentElement.dataset.theme;
  const btn = $('#themeBtn');
  if (!btn) return;
  btn.innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
  btn.setAttribute('aria-label', t === 'dark' ? '切换到浅色' : '切换到深色');
  btn.title = btn.getAttribute('aria-label');
}
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('atlas_theme', t); } catch (e) {}
  refreshThemeBtn();
}
function cycleTheme() {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}
function initTheme() {
  const q = new URLSearchParams(location.search);
  const themeParam = q.get('theme');
  let saved = null;
  try { saved = localStorage.getItem('atlas_theme'); } catch (e) {}
  document.documentElement.dataset.theme = (themeParam === 'light' || themeParam === 'dark')
    ? themeParam : (saved || 'light');
  refreshThemeBtn();
}

/* ---------------- 登录 ---------------- */
async function init() {
  initTheme();
  renderIcons();
  loadBrand();
  UI.bindAll(document);
  if (window.Motion && Motion.spotlight) Motion.spotlight();
  bindNavIndicator();
  bindChrome();
  let sess = null;
  try { sess = await api('api/session', { silent401: true }); } catch (e) { sess = null; }
  if (sess && sess.username) setUserUI(sess.username);
  if (sess) state.twoFactor = !!sess.twoFactor;
  if (sess && sess.loggedIn) showApp(); else showLogin();
}

function setUserUI(username) {
  const name = username || '账户';
  const un = $('#userBtnName');
  if (un) un.textContent = name;
  const ava = $('#userAva');
  if (ava) ava.textContent = String(name).trim().charAt(0).toUpperCase() || 'A';
}

// 导航流体指示块
function bindNavIndicator() {
  const nav = $('#nav');
  if (!nav) return;
  if (!nav.querySelector('.nav-fluid')) {
    const ind = document.createElement('span');
    ind.className = 'nav-fluid';
    ind.setAttribute('aria-hidden', 'true');
    nav.insertBefore(ind, nav.firstChild);
    nav.classList.add('has-fluid');
  }
  positionNavIndicator();
}
function positionNavIndicator() {
  const nav = $('#nav');
  if (!nav) return;
  const ind = nav.querySelector('.nav-fluid');
  const active = nav.querySelector('a.active');
  if (!ind || !active) return;
  ind.style.height = active.offsetHeight + 'px';
  ind.style.transform = 'translateY(' + active.offsetTop + 'px)';
  ind.classList.add('ready');
}

// 选项卡流体高亮：与顶部导航同源的「拉长再收拢」水滴过渡
function bindTabsFluid(el) {
  if (!el) return;
  if (!el._fluidBlob) {
    const blob = document.createElement('span');
    blob.className = 'tabs-fluid';
    blob.setAttribute('aria-hidden', 'true');
    el.insertBefore(blob, el.firstChild);
    el.classList.add('has-fluid');
    el._fluidBlob = blob;
    if (window.ResizeObserver) new ResizeObserver(() => positionTabsFluid(el, false)).observe(el);
    window.addEventListener('resize', () => positionTabsFluid(el, false));
  }
  positionTabsFluid(el, false);
}
function positionTabsFluid(el, animate) {
  const blob = el && el._fluidBlob;
  const active = el && el.querySelector('button.active');
  if (!blob || !active) return;
  // 用布局尺寸（offset*）而非 getBoundingClientRect，避免模态框缩放入场期间测到被 transform 缩小的值
  const x = active.offsetLeft;
  const y = active.offsetTop;
  const w = active.offsetWidth;
  const h = active.offsetHeight;
  const prev = blob._pos;
  if (animate && blob.classList.contains('ready') && prev) {
    const left = Math.min(prev.x, x);
    const right = Math.max(prev.x + prev.w, x + w);
    blob.style.transition = 'none';
    blob.style.width = (right - left) + 'px';
    blob.style.height = h + 'px';
    blob.style.transform = `translate(${left}px, ${y}px)`;
    void blob.offsetWidth;
    blob.style.transition = '';
    blob.style.width = w + 'px';
    blob.style.transform = `translate(${x}px, ${y}px)`;
  } else {
    blob.style.transition = 'none';
    blob.style.width = w + 'px';
    blob.style.height = h + 'px';
    blob.style.transform = `translate(${x}px, ${y}px)`;
    void blob.offsetWidth;
    blob.style.transition = '';
  }
  blob._pos = { x, y, w, h };
  blob.classList.add('ready');
}

// 页面级交互：状态栏（拖动 / 伸缩 / 悬浮 / 折叠）、图表重播、时钟、滚动磨砂
const SB_MODES = { float: '悬浮伸缩', bar: '通栏自适应', mini: '折叠胶囊' };
const SB_MIN_W = 360, SB_MAX_W = 720, SB_DEF_W = 480;

function bindChrome() {
  const island = $('#sbIsland');
  if (island) {
    island.addEventListener('click', () => toggleSbIsland());
  }
  const replay = $('#chartReplayBtn');
  if (replay) {
    replay.addEventListener('click', () => {
      if (state.chart && state.chart.replay) {
        state.chart.replay();
        replay.classList.add('spinning');
        setTimeout(() => replay.classList.remove('spinning'), 900);
      }
    });
  }
  updateClock();
  setInterval(updateClock, 1000);
  const onScroll = () => document.body.classList.toggle('scrolled', (window.scrollY || document.documentElement.scrollTop) > 4);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  window.addEventListener('resize', () => {
    clearTimeout(window._navTimer);
    window._navTimer = setTimeout(() => { positionNavIndicator(); layoutSb(); }, 120);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const isl = $('#sbIsland');
    if (!isl || !isl.classList.contains('open')) return;
    const anyModal = ['#modal', '#subModal'].some(sel => { const m = $(sel); return m && !m.classList.contains('hidden'); });
    if (!anyModal) closeSbIsland();
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-sb-mode]');
    if (!btn) return;
    applySbMode(btn.dataset.sbMode, true);
  });
  initStatusbar();
}

function initStatusbar() {
  const sb = $('#gostStatusbar');
  if (!sb) return;
  const st = state.statusbar = { mode: 'float', width: SB_DEF_W, pos: null, customPos: false };
  try {
    const m = localStorage.getItem('gost_sb_mode');
    if (SB_MODES[m]) st.mode = m;
    const w = parseInt(localStorage.getItem('gost_sb_width') || '0', 10);
    if (w >= SB_MIN_W && w <= SB_MAX_W) st.width = w;
    const p = JSON.parse(localStorage.getItem('gost_sb_pos') || 'null');
    if (p && typeof p.x === 'number' && typeof p.y === 'number') { st.pos = { x: p.x, y: p.y }; st.customPos = true; }
  } catch (e) { /* 忽略存储异常 */ }
  applySbMode(st.mode, false, true);
  const grip = $('#sbGrip');
  if (grip) {
    grip.addEventListener('pointerdown', startSbDrag);
    grip.addEventListener('dblclick', resetStatusbar);
    grip.addEventListener('keydown', e => {
      if (e.key === 'Home') { e.preventDefault(); resetStatusbar(); return; }
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      const step = e.shiftKey ? 24 : 8;
      const r = sb.getBoundingClientRect();
      let x = r.left, y = r.top;
      if (e.key === 'ArrowLeft') x -= step;
      if (e.key === 'ArrowRight') x += step;
      if (e.key === 'ArrowUp') y -= step;
      if (e.key === 'ArrowDown') y += step;
      st.customPos = true;
      st.pos = { x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) };
      layoutSb();
      saveSbState();
    });
  }
  const resize = $('#sbResize');
  if (resize) {
    resize.addEventListener('pointerdown', startSbResize);
    resize.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      if (st.mode !== 'float') return;
      closeSbIsland();
      const maxW = Math.max(280, Math.min(SB_MAX_W, window.innerWidth - 24));
      const step = e.shiftKey ? 48 : 16;
      st.width = Math.max(Math.min(SB_MIN_W, maxW), Math.min(st.width + (e.key === 'ArrowRight' ? step : -step), maxW));
      layoutSb();
      saveSbState();
    });
  }
  // 折叠胶囊形态：点击空白区域展开回悬浮形态
  sb.addEventListener('click', e => {
    if (sb.dataset.mode !== 'mini') return;
    if (e.target.closest('button, a, input, .dropdown, .dropdown-menu')) return;
    applySbMode('float', true);
  });
}

function applySbMode(mode, persist = true, silent = false) {
  const sb = $('#gostStatusbar'), st = state.statusbar;
  if (!sb || !st) return;
  if (!SB_MODES[mode]) mode = 'float';
  st.mode = mode;
  sb.dataset.mode = mode;
  if (mode === 'mini') closeSbIsland();
  if (persist) { try { localStorage.setItem('gost_sb_mode', mode); } catch (e) {} }
  $$('#sbModeMenu [data-sb-mode]').forEach(b => b.setAttribute('aria-checked', b.dataset.sbMode === mode ? 'true' : 'false'));
  const btn = $('#sbModeBtn');
  if (btn) btn.title = '切换状态栏形态（当前：' + SB_MODES[mode] + '）';
  layoutSb();
  if (persist && !silent) toast('状态栏形态：' + SB_MODES[mode]);
}

function layoutSb() {
  const sb = $('#gostStatusbar'), st = state.statusbar;
  if (!sb || !st) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  if (st.mode === 'bar') {
    sb.style.left = ''; sb.style.top = ''; sb.style.right = ''; sb.style.bottom = ''; sb.style.width = '';
    return;
  }
  const maxW = Math.max(280, Math.min(SB_MAX_W, vw - 24));
  const minW = Math.min(SB_MIN_W, maxW);
  st.width = Math.max(minW, Math.min(st.width || SB_DEF_W, maxW));
  sb.style.width = st.mode === 'float' ? st.width + 'px' : '';
  if (st.customPos && st.pos) {
    const w = sb.offsetWidth || st.width;
    const h = sb.offsetHeight || 50;
    st.pos.x = Math.max(8, Math.min(st.pos.x, vw - w - 8));
    st.pos.y = Math.max(8, Math.min(st.pos.y, vh - h - 8));
    sb.style.left = st.pos.x + 'px';
    sb.style.top = st.pos.y + 'px';
    sb.style.right = 'auto';
    sb.style.bottom = 'auto';
  } else {
    sb.style.left = (vw > 900 ? 272 : 12) + 'px';
    sb.style.right = 'auto';
    sb.style.top = 'auto';
    sb.style.bottom = (vw <= 600 ? 10 : 16) + 'px';
  }
}

function resetStatusbar() {
  const st = state.statusbar;
  if (!st) return;
  st.pos = null;
  st.customPos = false;
  st.width = SB_DEF_W;
  try { localStorage.removeItem('gost_sb_pos'); localStorage.removeItem('gost_sb_width'); } catch (e) {}
  layoutSb();
  toast('状态栏位置与宽度已复位');
}

function saveSbState() {
  const st = state.statusbar;
  if (!st) return;
  try {
    localStorage.setItem('gost_sb_pos', JSON.stringify(st.pos || {}));
    localStorage.setItem('gost_sb_width', String(Math.round(st.width || SB_DEF_W)));
  } catch (e) {}
}

function startSbDrag(e) {
  const sb = $('#gostStatusbar'), st = state.statusbar;
  if (!sb || !st || st.mode === 'bar') return;
  if (e.button !== undefined && e.button !== 0) return;
  const rect = sb.getBoundingClientRect();
  const startX = e.clientX, startY = e.clientY, origL = rect.left, origT = rect.top;
  sb.style.left = origL + 'px';
  sb.style.top = origT + 'px';
  sb.style.right = 'auto';
  sb.style.bottom = 'auto';
  st.customPos = true;
  let raf = 0, lastEv = null;
  const apply = () => {
    raf = 0;
    if (!lastEv) return;
    const w = sb.offsetWidth, h = sb.offsetHeight;
    const x = Math.max(8, Math.min(origL + lastEv.clientX - startX, window.innerWidth - w - 8));
    const y = Math.max(8, Math.min(origT + lastEv.clientY - startY, window.innerHeight - h - 8));
    sb.style.left = x + 'px';
    sb.style.top = y + 'px';
  };
  const move = ev => { lastEv = ev; if (!raf) raf = requestAnimationFrame(apply); if (ev.cancelable) ev.preventDefault(); };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (raf) cancelAnimationFrame(raf);
    const r = sb.getBoundingClientRect();
    st.pos = { x: Math.round(r.left), y: Math.round(r.top) };
    saveSbState();
  };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  if (e.cancelable) e.preventDefault();
}

function startSbResize(e) {
  const sb = $('#gostStatusbar'), st = state.statusbar;
  if (!sb || !st || st.mode !== 'float') return;
  if (e.button !== undefined && e.button !== 0) return;
  closeSbIsland();
  const rect = sb.getBoundingClientRect();
  const startX = e.clientX, startW = rect.width;
  st.width = Math.round(startW);
  sb.style.width = startW + 'px';
  let raf = 0, lastEv = null;
  const apply = () => {
    raf = 0;
    if (!lastEv) return;
    const maxW = Math.min(SB_MAX_W, window.innerWidth - 24);
    const minW = Math.min(SB_MIN_W, maxW);
    const w = Math.max(minW, Math.min(startW + lastEv.clientX - startX, maxW));
    sb.style.width = Math.round(w) + 'px';
    st.width = Math.round(w);
  };
  const move = ev => { lastEv = ev; if (!raf) raf = requestAnimationFrame(apply); if (ev.cancelable) ev.preventDefault(); };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (raf) cancelAnimationFrame(raf);
    saveSbState();
    layoutSb();
  };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  if (e.cancelable) e.preventDefault();
}

function toggleSbIsland(force) {
  const island = $('#sbIsland'), sb = $('#gostStatusbar');
  if (!island || !sb) return;
  const open = typeof force === 'boolean' ? force : !island.classList.contains('open');
  island.classList.toggle('open', open);
  island.setAttribute('aria-expanded', open ? 'true' : 'false');
  sb.classList.toggle('sb-metrics-open', open);
  if (open) setTimeout(() => {
    if (!island.classList.contains('open')) return;
    const st = state.statusbar;
    if (st && st.customPos && st.pos) {
      const r = sb.getBoundingClientRect();
      if (r.right > window.innerWidth - 8) { st.pos.x = Math.max(8, window.innerWidth - r.width - 8); sb.style.left = st.pos.x + 'px'; }
      if (r.bottom > window.innerHeight - 8) { st.pos.y = Math.max(8, window.innerHeight - r.height - 8); sb.style.top = st.pos.y + 'px'; }
      saveSbState();
    }
  }, 560);
}
function closeSbIsland() {
  const island = $('#sbIsland'), sb = $('#gostStatusbar');
  if (island) { island.classList.remove('open'); island.setAttribute('aria-expanded', 'false'); }
  if (sb) sb.classList.remove('sb-metrics-open');
}

function updateClock() {
  const el = $('#sbClock');
  if (!el) return;
  const d = new Date();
  const p = x => String(x).padStart(2, '0');
  el.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

// 左上角 LOGO+标题点击回概览
document.getElementById('brandBtn').onclick = () => {
  const link = document.querySelector('#nav a[data-view="overview"]');
  if (link) link.click();
};

// loadBrand 读取站点标题（公开接口，登录页同样生效）并应用到左上角与浏览器标题。
async function loadBrand() {
  try {
    const b = await api('api/brand');
    applyBrand(b.siteTitle || '');
  } catch (e) { /* 默认标题 */ }
}
function applyBrand(title) {
  const t = (title || '').trim() || 'Gost-WebUI';
  state.siteTitle = t;
  const el = $('#brandTitle'); if (el) el.textContent = t;
  document.title = t;
  const lt = $('#loginTitle'); if (lt) lt.textContent = '登录 ' + t;
  const fv = $('#footerVersion');
  if (fv) fv.textContent = t + (state.version ? ' v' + String(state.version).replace(/^v/, '') : '');
}

function showLogin() {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  clearInterval(state.timer);
  state.timer = null;
  resetLoginStep();
  ['#subModal', '#modal'].forEach(sel => {
    const m = $(sel);
    if (m && !m.classList.contains('hidden')) {
      if (typeof closeDialog === 'function') closeDialog(m);
      else { m.classList.add('hidden'); m.innerHTML = ''; }
    }
  });
  const app = $('#app'); if (app) app.inert = false;
  state.sysSheetOpen = false;
}

/* 登录两步：密码 / 动态码 */
function resetLoginStep() {
  state.challenge = '';
  const code = $('#loginCode');
  if (code) code.value = '';
  const rm = $('#loginRemember');
  if (rm) rm.checked = false;
  showLoginStep(1);
}
function showLoginStep(step) {
  $('#loginStep1').classList.toggle('hidden', step !== 1);
  $('#loginStep2').classList.toggle('hidden', step !== 2);
  clearLoginError();
}
function clearLoginError() {
  ['#loginErr', '#loginErr2'].forEach(sel => {
    const el = $(sel);
    if (el) { el.textContent = ''; el.classList.add('hidden'); }
  });
}
function loginError(msg) {
  const onStep2 = !$('#loginStep2').classList.contains('hidden');
  const el = $(onStep2 ? '#loginErr2' : '#loginErr');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden', 'shake');
  void el.offsetWidth;
  el.classList.add('shake');
}
function showApp() {
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderIcons();
  requestAnimationFrame(() => { bindNavIndicator(); positionNavIndicator(); });
  // 右上角显示当前登录用户名
  api('api/session').then(s => {
    if (s && s.username) setUserUI(s.username);
    state.twoFactor = !!(s && s.twoFactor);
  }).catch(() => {});
  refresh2FAState();
  refreshAll();
  if (!state.timer) state.timer = setInterval(refreshAll, 5000);
  if (!state.versionLoaded) {
    state.versionLoaded = true;
    api('api/system').then(sys => {
      const v = (sys.panel && sys.panel.version) || '';
      if (v) { state.version = v; applyBrand(state.siteTitle); }
    }).catch(() => {});
  }
}

$('#loginBtn').onclick = async () => {
  const btn = $('#loginBtn');
  btn.disabled = true;
  btn.classList.add('signing-in');
  clearLoginError();
  try {
    const r = await api('api/login', {
      method: 'POST',
      silent401: true,
      body: { username: $('#loginUser').value.trim(), password: $('#loginPass').value },
    });
    if (r && r.need2fa) {
      state.challenge = r.challenge || '';
      $('#loginPass').value = '';
      showLoginStep(2);
      setTimeout(() => $('#loginCode').focus(), 30);
      return;
    }
    $('#loginPass').value = '';
    showApp();
  } catch (e) {
    loginError(e.message);
  } finally { btn.disabled = false; btn.classList.remove('signing-in'); }
};
$('#loginOtpBtn').onclick = async () => {
  const code = $('#loginCode').value.trim();
  if (!code) { loginError('请输入动态码或恢复码'); return; }
  const btn = $('#loginOtpBtn');
  btn.disabled = true;
  clearLoginError();
  try {
    await api('api/login/2fa', {
      method: 'POST',
      silent401: true,
      body: { challenge: state.challenge, code, remember: !!$('#loginRemember').checked },
    });
    resetLoginStep();
    showApp();
  } catch (e) {
    loginError(e.message);
    // 挑战过期或失败次数用尽时，回到第一步重新输入密码
    if (/过期|重新登录/.test(e.message)) state.challenge = '';
  } finally { btn.disabled = false; }
};
$('#loginBackBtn').onclick = () => { state.challenge = ''; showLoginStep(1); };
$('#loginCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('#loginOtpBtn').click(); });
$('#loginPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('#loginBtn').click(); });
// 账户菜单由 Atlas UI 的 UI.bindAll 绑定
$('#userPwBtn').onclick = () => openPasswordModal();
$('#user2faBtn').onclick = () => open2FAModal();
$('#sec2faBtn').onclick = () => open2FAModal();
$('#revokeSessionsBtn').onclick = async () => {
  if (!await uiConfirm('将注销除本机外的全部登录会话，已记住的可信设备不受影响。确定继续？', { title: '注销其它设备', okText: '注销', danger: true })) return;
  try {
    const r = await api('api/sessions/revoke-others', { method: 'POST' });
    toast(`已注销 ${(r && r.revoked) || 0} 个会话`);
  } catch (e) { toast(e.message, 'err'); }
};
$('#userAboutBtn').onclick = () => openAboutModal();
$('#logoutBtn').onclick = async () => {
  if (!await uiConfirm('退出登录后需要重新输入密码，确定退出？', { title: '退出登录', okText: '退出', danger: true })) return;
  try { await api('api/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
  showLogin();
};
$('#sysSettingsBtn').onclick = () => openSystemSettingsModal();
$('#refreshBtn').onclick = async () => {
  const btn = $('#refreshBtn');
  btn.classList.add('spinning');
  try { await refreshAll(true); } finally { setTimeout(() => btn.classList.remove('spinning'), 500); }
};
$('#themeBtn').onclick = cycleTheme;

/* ---------------- 视图 ---------------- */
$('#nav').addEventListener('click', e => {
  const a = e.target.closest('a[data-view]');
  if (a) { e.preventDefault(); setView(a.dataset.view); }
});

const VIEW_TITLE = {
  overview: '网络概览 / Overview',
  nodes: '节点管理 / Nodes',
  notify: '通知提醒 / Notify',
  system: '订阅与证书 / Subscription',
};
function setView(view) {
  state.view = view;
  $$('#nav a').forEach(a => {
    const on = a.dataset.view === view;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
  $('#viewTitle').textContent = VIEW_TITLE[view] || '';
  requestAnimationFrame(positionNavIndicator);
  if (view === 'overview') renderOverview();
  if (view === 'nodes') renderNodes();
  if (view === 'notify') loadNotify();
  if (view === 'system') loadSystem();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------- 数据刷新 ---------------- */
async function refreshAll(manual = false) {
  try {
    const [ov, nd] = await Promise.all([api('api/overview'), api('api/nodes')]);
    state.overview = ov;
    state.nodes = nd.nodes || [];
    state.publicHost = nd.publicHost || '';
    state.publicHostPrivate = nd.publicHostPrivate === true;
    renderStatusBar();
    renderHostWarn();
    if (state.view === 'overview') renderOverview();
    if (state.view === 'nodes') renderNodes();
    if (state.view === 'notify' && !state.notify) await loadNotify();
    if (state.view === 'system' || state.sysSheetOpen) await loadSystem();
    if (manual) toast('已刷新');
  } catch (e) {
    if (e.message !== '未登录') toast(e.message, 'err');
  }
}

function renderStatusBar() {
  const ov = state.overview || {};
  const g = ov.gost || {};
  const met = (ov.host && ov.host.metrics) || {};
  const ok = g.running && g.reachable !== false;
  const dot = $('#gostDot');
  if (dot) dot.className = 'sb-dot ' + (ok ? 'ok' : 'bad');
  const gt = $('#gostText');
  if (gt) gt.textContent = ok ? `gost 运行中 · PID ${g.pid || '—'}` : (g.running ? 'gost 异常' : 'gost 未运行');
  // 侧栏工作区状态
  const pulse = $('#wsPulse');
  if (pulse) pulse.className = 'ws-pulse ' + (ok ? 'ok' : 'bad');
  const wt = $('#wsStatusTitle'); if (wt) wt.textContent = ok ? 'GOST 引擎 · 运行中' : 'GOST 引擎 · 未连接';
  const wst = $('#wsStatusText');
  if (wst) wst.textContent = `${state.nodes.length} 个节点 · ${state.publicHost || '未检测到地址'}`;
  const sbh = $('#sbHost'); if (sbh) sbh.textContent = state.publicHost || '—';
  const nc = $('#navNodeCount'); if (nc) nc.textContent = state.nodes.length ? String(state.nodes.length) : '';
  const ic = $('#islandMiniText'); if (ic) ic.textContent = `${state.nodes.length} 节点`;
  const isl = $('#sbIsland');
  if (isl) isl.title = ok ? 'gost 运行中，点击查看主机指标' : 'gost 未运行，点击查看主机指标';
  const set = (sel, val) => { const el = $(sel); if (el) el.textContent = val; };
  set('#islCpu', (met.cpuPercent || 0).toFixed(0) + '%');
  set('#islMem', (met.memPercent || 0).toFixed(0) + '%');
  set('#islDisk', (met.diskPercent || 0).toFixed(0) + '%');
  const nodes = ov.nodes || {};
  set('#islNodes', `${nodes.enabled || 0}/${nodes.total || 0}`);
}

function renderHostWarn() {
  const html = state.publicHostPrivate ? `<div class="notice warn">
    当前服务器地址 <b>${esc(state.publicHost)}</b> 是内网地址，外部客户端无法连接。
    请到「系统设置 → 服务器地址」填写公网 IP 或域名。</div>` : '';
  ['#hostWarn', '#hostWarnOverview'].forEach(sel => {
    const el = $(sel);
    if (el) el.innerHTML = html;
  });
}

/* ---------------- 概览 ---------------- */
const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
function setHTML(el, html) {
  if (!el) return false;
  if (el._html === html) return false;
  el._html = html;
  el.innerHTML = html;
  return true;
}

function renderOverview() {
  const ov = state.overview;
  if (!ov) return;
  const n = ov.nodes || {}, t = ov.today || {}, m = ov.month || {}, all = ov.total || {};
  const statHtml = `
    <div class="card metric" data-spotlight>
      <div class="k">节点</div>
      <div class="v">${n.enabled || 0}<small> / ${n.total || 0}</small></div>
      <div class="s">${n.blocked ? `${n.blocked} 个已超限暂停` : '全部正常'}</div>
    </div>
    <div class="card metric" data-spotlight>
      <div class="k">当前连接</div>
      <div class="v">${n.currentConns || 0}</div>
      <div class="s">累计连接 ${n.totalConns || 0}</div>
    </div>
    <div class="card metric" data-spotlight>
      <div class="k">今日流量</div>
      <div class="v">${fmtBytes((t.in || 0) + (t.out || 0))}</div>
      <div class="s">上行 ${fmtBytes(t.in)} · 下行 ${fmtBytes(t.out)}</div>
    </div>
    <div class="card metric" data-spotlight>
      <div class="k">本月流量</div>
      <div class="v">${fmtBytes((m.in || 0) + (m.out || 0))}</div>
      <div class="s">上行 ${fmtBytes(m.in)} · 下行 ${fmtBytes(m.out)}</div>
    </div>`;
  setHTML($('#statCards'), statHtml);

  const allSum = (all.in || 0) + (all.out || 0);
  setHTML($('#chartTotal'), `累计 ${fmtBytes(allSum)}${ov.series && ov.series.length ? ' · 近 30 天' : ' · 暂无流量数据'}`);

  renderHostCards((ov.host && ov.host.metrics) || {});
  renderTopNodes(ov.top || []);

  const series = (ov.series || []).slice(-30);
  const host = $('#chartHost');
  if (!host) return;
  if (!series.length) {
    host.innerHTML = '<div class="chart-empty"><span data-icon="activity"></span><p>暂无流量数据，节点产生流量后将在这里绘制曲线</p></div>';
    renderIcons(host);
    state.chart = null;
    state._chartKey = '';
    return;
  }
  const key = series.map(p => `${p.ts}:${p.in || 0}:${p.out || 0}`).join('|');
  if (key === state._chartKey && host.querySelector('canvas')) return;
  // 轮询时流量会持续变化：图表最多 30s 重绘一次，避免频繁重建 Canvas 与动画抖动
  if (state._chartKey && host.querySelector('canvas') && Date.now() - (state._chartLast || 0) < 30000) return;
  state._chartKey = key;
  state._chartLast = Date.now();
  host.innerHTML = '<canvas id="chart" class="chart-box" height="230" role="img" aria-label="近30天上行和下行流量趋势"></canvas>';
  const canvas = host.querySelector('canvas');
  const animate = !state._overviewSeen;
  state._overviewSeen = true;
  if (window.Advanced && Advanced.chart) {
    state.chart = Advanced.chart.line(canvas, {
      labels: series.map(p => fmtDay(p.ts)),
      series: [
        { name: '上行', data: series.map(p => p.in || 0) },
        { name: '下行', data: series.map(p => p.out || 0) },
      ],
      format: v => fmtBytes(v),
      yFormat: v => fmtBytes(v),
      padding: { l: 68, r: 16, t: 14, b: 26 },
      duration: 900,
      animate,
    });
  }
}

function renderHostCards(met) {
  const bars = [
    { label: 'CPU', k: 'CPU 负载', v: (met.load1 || 0).toFixed(2), s: `${met.cpuCount || 0} 核 · 使用率 ${(met.cpuPercent || 0).toFixed(1)}%`, pct: Math.min(100, Math.max(0, met.cpuPercent || 0)) },
    { label: 'MEM', k: '内存', v: `${(met.memPercent || 0).toFixed(1)}%`, s: `${fmtBytes(met.memUsed)} / ${fmtBytes(met.memTotal)}`, pct: Math.min(100, Math.max(0, met.memPercent || 0)) },
    { label: 'DISK', k: '磁盘', v: `${(met.diskPercent || 0).toFixed(1)}%`, s: `${fmtBytes(met.diskUsed)} / ${fmtBytes(met.diskTotal)}`, pct: Math.min(100, Math.max(0, met.diskPercent || 0)) },
  ];
  const html = bars.map(b => {
    const cls = b.pct >= 90 ? 'bad' : b.pct >= 75 ? 'warn' : '';
    return `<div class="card host-card" data-spotlight>
      <div class="ring" data-pct="${b.pct}" style="--pct:0"><span><b>0%</b><small>${b.label}</small></span></div>
      <div class="host-text metric">
        <div class="k">${b.k}</div>
        <div class="v">${b.v}</div>
        <div class="s">${b.s}</div>
        <div class="meter"><i class="${cls}" style="width:${b.pct}%"></i></div>
      </div>
    </div>`;
  }).join('');
  const box = $('#hostCards');
  if (setHTML(box, html)) {
    if (!state._ringsSeen) {
      state._ringsSeen = true;
      animateRings(box);
    } else {
      setRingsInstant(box);
    }
  }
}

function setRingsInstant(root) {
  $$('.ring[data-pct]', root).forEach(el => {
    const target = parseFloat(el.dataset.pct) || 0;
    el.style.setProperty('--pct', target);
    const label = el.querySelector('span b');
    if (label) label.textContent = Math.round(target) + '%';
  });
}

function animateRings(root) {
  if (!root) return;
  const reduce = reduceMotion();
  $$('.ring[data-pct]', root).forEach(el => {
    const target = parseFloat(el.dataset.pct) || 0;
    const label = el.querySelector('span b');
    if (reduce) {
      el.style.setProperty('--pct', target);
      if (label) label.textContent = Math.round(target) + '%';
      return;
    }
    const start = performance.now();
    const dur = 900;
    const from = parseFloat(el.style.getPropertyValue('--pct')) || 0;
    if (label) label.textContent = Math.round(from) + '%';
    const step = now => {
      const p = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      const val = from + (target - from) * e;
      el.style.setProperty('--pct', val.toFixed(1));
      if (label) label.textContent = Math.round(val) + '%';
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function renderTopNodes(top) {
  const box = $('#topNodes');
  if (!top.length) {
    setHTML(box, '<div class="empty"><span class="empty-title">暂无数据</span><p>先添加一个节点，流量排行会显示在这里。</p></div>');
    return;
  }
  const max = Math.max(1, ...top.map(x => (x.in || 0) + (x.out || 0)));
  const html = `<div class="table-wrap"><table><thead><tr>
    <th>节点</th><th>状态</th><th style="width:38%">用量</th><th class="right">本月流量</th>
    </tr></thead><tbody>${top.map(x => {
      const sum = (x.in || 0) + (x.out || 0);
      const pct = Math.max(0, Math.round(sum / max * 100));
      return `<tr>
        <td>${esc(x.name)}</td>
        <td>${x.enabled ? (x.blocked ? '<span class="status-inline"><span class="status-dot bad"></span>超限暂停</span>' : '<span class="status-inline"><span class="status-dot ok"></span>运行中</span>') : '<span class="status-inline"><span class="status-dot"></span>已停用</span>'}</td>
        <td><div class="meter"><i style="width:${pct}%"></i></div></td>
        <td class="right mono">${fmtBytes(sum)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  setHTML(box, html);
}

function statusTag(enabled, blocked) {
  // 常态不显示文字（开关本身即状态）；仅超限暂停时提示
  if (enabled && blocked) return '<span class="status-inline"><span class="status-dot bad"></span>超限暂停</span>';
  return '';
}
/* 节点表专用：开关 + 异常徽标 */
function nodeStatusCell(n) {
  const blocked = n.live && n.live.quotaBlocked;
  const badge = (n.enabled && blocked) ? '<span class="status-inline"><span class="status-dot bad"></span>超限暂停</span>' : '';
  return `<button class="node-toggle" type="button" data-act="toggle" data-id="${esc(n.id)}" role="switch" aria-checked="${!!n.enabled}" aria-label="${n.enabled ? '停用' : '启用'}${esc(n.name)}"><span class="toggle-track"></span></button>${badge}`;
}

function fmtHour(ts) {
  const d = new Date(ts * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}
function fmtHourTip(ts) {
  const d = new Date(ts * 1000);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:00 – ${String(d.getHours()).padStart(2, '0')}:59`;
}
function fmtDayTip(ts, bucket) {
  const d = new Date(ts * 1000);
  const day = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  return bucket >= 86400 ? `${day} 全天` : `${day} ${String(d.getHours()).padStart(2, '0')}:00 时段`;
}
function niceCeil(v) {
  if (v <= 0) return 0;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  const n = v / base;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return m * base;
}

/* ---------------- 节点列表 ---------------- */
function renderNodes() {
  const wrap = $('#nodeTable');
  const nodes = state.nodes;
  const active = nodes.filter(n => n.enabled && !(n.live && n.live.quotaBlocked)).length;
  const monthSum = nodes.reduce((sum, n) => sum + (n.monthIn || 0) + (n.monthOut || 0), 0);
  setHTML($('#nodesSummary'), `${nodes.length} 个节点 · ${active} 个已启用 · 本月 ${fmtBytes(monthSum)}`);
  if (!nodes.length) {
    const changed = setHTML(wrap, `<div class="empty"><span data-icon="server"></span><span class="empty-title">暂无节点</span><p>添加第一个节点，开始中转。</p><button class="btn secondary sm" data-act="add" type="button"><span data-icon="plus"></span>添加节点</button></div>`);
    if (changed) UI.bindAll(wrap);
    return;
  }
  const html = `<table>
    <thead><tr><th>节点名称 / 落地机</th><th>监听端口</th><th>本月用量 / 配额</th><th>状态</th><th class="right">操作</th></tr></thead>
    <tbody>${nodes.map(n => `<tr>
      <td><button class="node-select" type="button" data-act="detail" data-id="${esc(n.id)}" aria-label="查看${esc(n.name)}详情"><span class="node-ico">${icon('server')}</span><span><b>${esc(n.name)}</b><small>${esc(n.protocol || 'TCP')}${n.mode === 'gost' ? ' · GOST' : ''}${n.udp ? ' · TCP+UDP' : ''} / ${n.mode === 'reality' ? '本机 sing-box' : (n.mode === 'gost' && n.gostLocal ? '本机落地' : `${esc(n.targetHost)}:${n.targetPort}`)}</small></span></button></td>
      <td class="mono">${n.listenPort}</td>
      <td class="node-quota"><span class="mono">${fmtBytes((n.monthIn || 0) + (n.monthOut || 0))}</span>${quotaCell(n)}</td>
      <td><div class="node-status-cell">${nodeStatusCell(n)}</div></td>
      <td class="ops right"><div class="dropdown">
        <button class="btn ghost sm dropdown-toggle" type="button" data-act="menu" data-id="${esc(n.id)}" aria-label="${esc(n.name)}的操作" aria-expanded="false" aria-haspopup="menu">操作${icon('chevron', 'sm')}</button>
        <div class="dropdown-menu" role="menu">
          <button type="button" data-act="copy" data-id="${esc(n.id)}">${icon('copy')}复制链接</button>
          <button type="button" data-act="sub" data-id="${esc(n.id)}">${icon('rss')}订阅</button>
          <button type="button" data-act="detail" data-id="${esc(n.id)}">${icon('qr')}详情</button>
          <button type="button" data-act="edit" data-id="${esc(n.id)}">${icon('edit')}编辑</button>
          <button type="button" data-act="toggle" data-id="${esc(n.id)}">${icon('power')}${n.enabled ? '停用' : '启用'}</button>
          <div class="menu-sep"></div>
          <button type="button" data-act="del" data-id="${esc(n.id)}" class="danger">${icon('trash')}删除</button>
        </div>
      </div></td>
    </tr>`).join('')}</tbody></table>`;
  if (setHTML(wrap, html)) UI.bindAll(wrap);
}

function quotaCell(n) {
  if (!n.quota || !n.quota.enabled || !n.quota.bytes) return '<span class="tertiary">不限</span>';
  const lv = n.live || {};
  const used = lv.quotaUsed || 0;
  const pct = Math.min(100, used / n.quota.bytes * 100);
  const cls = pct >= 95 ? 'bad' : pct >= 80 ? 'warn' : '';
  const period = { daily: '每日', monthly: '每月', total: '总量' }[n.quota.period] || '';
  return `<div class="mono" style="font-size:12px">${fmtBytes(used)} / ${fmtBytes(n.quota.bytes)} · ${period}</div>
    <div class="meter"><i class="${cls}" style="width:${Math.max(0, pct)}%"></i></div>`;
}

async function nodeTableClick(e) {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  const act = btn.dataset.act;
  if (act === 'add') { openNodeForm(null); return; }
  if (act === 'menu') return; // 由 Atlas UI dropdown 处理开合
  const node = state.nodes.find(x => x.id === id);
  if (!node) return;
  switch (act) {
    case 'copy': {
      const r = await api(`api/nodes/${id}/link`).catch(err => { toast(err.message, 'err'); return null; });
      if (r && r.url) copyText(r.url);
      break;
    }
    case 'detail': openDetail(node); break;
    case 'sub': openNodeSub(node); break;
    case 'edit': openNodeForm(node); break;
    case 'toggle':
      try {
        await api(`api/nodes/${id}/toggle`, { method: 'POST', body: { enabled: !node.enabled } });
        toast(node.enabled ? '已停用' : '已启用');
        refreshAll();
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'del':
      if (!await uiConfirm(`确定删除节点「${node.name}」？会同时停止该监听端口。`, { title: '删除节点', okText: '删除', danger: true })) return;
      try {
        await api(`api/nodes/${id}`, { method: 'DELETE' });
        toast('已删除');
        refreshAll();
      } catch (err) { toast(err.message, 'err'); }
      break;
  }
}
$('#nodeTable').addEventListener('click', nodeTableClick);
document.body.addEventListener('click', e => { if (e.target.closest('body > .dropdown-menu')) nodeTableClick(e); });
$('#addNodeBtn').onclick = () => openNodeForm(null);
function closeAllDropdowns() {
  $$('.dropdown-menu.open').forEach(m => m.classList.remove('open'));
  $$('.dropdown.open').forEach(d => {
    d.classList.remove('open');
    d.querySelector('.dropdown-toggle')?.setAttribute('aria-expanded', 'false');
  });
}

/* ---------------- 弹窗 ---------------- */
let modalPreviousFocus = null;
function dialogEl() {
  const sub = $('#subModal');
  return (sub && !sub.classList.contains('hidden')) ? sub : $('#modal');
}
function anyDialogOpen() {
  return ['#modal', '#subModal'].some(sel => { const m = $(sel); return m && !m.classList.contains('hidden'); });
}
function moveSheetHome() {
  const sheet = document.getElementById('sysSettingsSheet');
  const host = document.getElementById('sysSettingsHost');
  if (sheet && host && sheet.parentNode !== host) host.appendChild(sheet);
}
function closeDialog(m) {
  if (!m || m.classList.contains('hidden')) return;
  const isBase = m.id === 'modal';
  if (isBase) {
    moveSheetHome();
    state.sysSheetOpen = false;
    const sub = $('#subModal'); if (sub) { sub.inert = false; if (!sub.classList.contains('hidden')) { sub.classList.add('hidden'); sub.innerHTML = ''; } }
  } else {
    const base = $('#modal'); if (base) base.inert = false;
  }
  m.classList.add('hidden');
  m.innerHTML = '';
  m.removeAttribute('aria-label');
  m.inert = false;
  m.onclick = null;
  if (!anyDialogOpen() && $('#app')) $('#app').inert = false;
  if (modalPreviousFocus?.isConnected) { try { modalPreviousFocus.focus(); } catch (e) {} }
}
function closeModal() {
  const sub = $('#subModal'), base = $('#modal');
  if (sub && !sub.classList.contains('hidden')) return closeDialog(sub);
  if (base && !base.classList.contains('hidden')) return closeDialog(base);
}
function openModal(html, wide) {
  const base = $('#modal'), sub = $('#subModal');
  if (!base) return;
  const baseOpen = !base.classList.contains('hidden');
  const useSub = baseOpen && state.sysSheetOpen && sub;
  const m = useSub ? sub : base;
  if (m.classList.contains('hidden')) modalPreviousFocus = document.activeElement;
  if (!useSub) { if (baseOpen) { moveSheetHome(); state.sysSheetOpen = false; } }
  const box = document.createElement('div');
  box.className = 'modal-box' + (wide ? ' wide' : '');
  box.setAttribute('tabindex', '-1');
  box.innerHTML = html;
  m.innerHTML = '';
  m.appendChild(box);
  m.classList.remove('hidden');
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  m.setAttribute('aria-label', box.querySelector('h2')?.textContent || '详情');
  m.onclick = e => { if (e.target === m) closeModal(); };
  UI.bindAll(box);
  $$('.modal-close', box).forEach(b => b.setAttribute('aria-label', '关闭弹窗'));
  $$('.modal-close, [data-close]', box).forEach(b => b.addEventListener('click', () => closeModal()));
  if ($('#app')) $('#app').inert = true;
  if (useSub) base.inert = true;
  else if (sub) sub.inert = false;
  requestAnimationFrame(() => { try { box.focus({ preventScroll: true }); } catch (e) {} });
}
// 自定义确认弹窗（替代浏览器原生 confirm）：返回 Promise<boolean>
function uiConfirm(message, { title = '确认操作', okText = '确定', danger = false } = {}) {
  return new Promise(resolve => {
    const base = $('#modal'), sub = $('#subModal');
    const useSub = base && !base.classList.contains('hidden') && state.sysSheetOpen && sub;
    const m = useSub ? sub : base;
    if (!m) return resolve(false);
    const wasHidden = m.classList.contains('hidden');
    if (wasHidden) modalPreviousFocus = document.activeElement;
    m.innerHTML = `<div class="modal-box confirm-box" tabindex="-1">
      <h2>${esc(title)}</h2>
      <p class="confirm-msg">${esc(message).replace(/\n/g, '<br>')}</p>
      <div class="confirm-actions">
        <button class="btn secondary sm" data-r="0" type="button">取消</button>
        <button class="btn ${danger ? 'danger' : ''} sm" data-r="1" type="button">${esc(okText)}</button>
      </div>
    </div>`;
    m.classList.remove('hidden');
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', title);
    const done = v => {
      m.classList.add('hidden'); m.innerHTML = ''; m.onclick = null; m.removeAttribute('aria-label'); m.inert = false;
      if (useSub) { if (base) base.inert = false; }
      else { moveSheetHome(); state.sysSheetOpen = false; if (sub) { sub.inert = false; if (!sub.classList.contains('hidden')) { sub.classList.add('hidden'); sub.innerHTML = ''; } } }
      if (!anyDialogOpen() && $('#app')) $('#app').inert = false;
      if (wasHidden && modalPreviousFocus?.isConnected) { try { modalPreviousFocus.focus(); } catch (e) {} }
      resolve(v);
    };
    m.onclick = e => {
      const b = e.target.closest('[data-r]');
      if (b) return done(b.dataset.r === '1');
      if (e.target === m) done(false);
    };
    m.querySelector('[data-r="1"]').focus();
    if ($('#app')) $('#app').inert = true;
    if (useSub) base.inert = true;
  });
}

// 系统设置（面板访问 / 服务器地址 / 账号安全 / gost 进程 / 数据备份）以模态框承载
async function openSystemSettingsModal(tab) {
  const sheet = document.getElementById('sysSettingsSheet');
  if (!sheet) return;
  const sub = $('#subModal');
  if (sub && !sub.classList.contains('hidden')) closeDialog(sub);
  const tabs = [
    ['access', '面板访问'],
    ['host', '服务器地址'],
    ['security', '账号安全'],
    ['gost', 'gost 进程'],
    ['backup', '数据备份'],
  ];
  const html = `<div class="sys-settings-modal">
    <div class="modal-head">
      <div><h2>系统设置</h2><div class="sys-modal-desc">面板访问、服务器地址、账号安全、gost 进程与数据备份</div></div>
      <button class="modal-close" type="button" aria-label="关闭弹窗">×</button>
    </div>
    <div class="tabs raised sys-sheet-tabs" id="sysSheetTabs" role="tablist">
      ${tabs.map(([id, label]) => `<button type="button" role="tab" data-sys-tab="${id}">${label}</button>`).join('')}
    </div>
    <div id="sysSheetSlot" class="sys-sheet-slot"></div>
  </div>`;
  openModal(html, true);
  const box = dialogEl().querySelector('.modal-box');
  const slot = box.querySelector('#sysSheetSlot');
  if (slot) slot.appendChild(sheet);
  state.sysSheetOpen = true;
  dialogEl().setAttribute('aria-label', '系统设置');
  const showTab = name => {
    $$('#sysSheetTabs button').forEach(b => {
      const on = b.dataset.sysTab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.sys-pane', sheet).forEach(p => { p.hidden = p.dataset.sysPane !== name; });
    const tabsEl = $('#sysSheetTabs');
    if (tabsEl) positionTabsFluid(tabsEl, !!tabsEl._fluidBlob);
  };
  $$('#sysSheetTabs button').forEach(b => {
    b.addEventListener('click', () => showTab(b.dataset.sysTab));
    b.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const list = $$('#sysSheetTabs button');
      const i = list.indexOf(b);
      const next = list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
      if (next) { next.focus(); showTab(next.dataset.sysTab); }
    });
  });
  bindTabsFluid($('#sysSheetTabs'));
  showTab(tab || 'access');
  // 拉取最新数据并刷新表单 / 两步验证状态
  await loadSystem();
  refresh2FAState();
}

// 修改密码弹窗（从右上角用户菜单打开）
// 已开启两步验证时需同时提供动态码，避免会话被劫持后直接改密。
async function openPasswordModal() {
  try {
    const st = await api('api/2fa');
    state.twoFactor = !!st.enabled;
    renderSecurityCard(st);
  } catch (e) { /* 读取失败时按旧状态展示 */ }
  openModal(`
    <div class="modal-head"><h2>修改密码</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="row">
      <div class="field"><label for="pwOld">原密码</label><input id="pwOld" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="pwNew">新密码（至少 8 位）</label><input id="pwNew" type="password" autocomplete="new-password"></div>
    </div>
    ${state.twoFactor ? `<div class="field"><label for="pwCode">动态验证码</label><input id="pwCode" inputmode="numeric" maxlength="20" autocomplete="one-time-code" placeholder="6 位验证码或恢复码"><div class="hint">已开启两步验证，改密码需同时提供动态码</div></div>` : ''}
    <div class="modal-foot" style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
      <button class="btn secondary sm" id="pwCancelBtn">取消</button>
      <button class="btn sm" id="pwSubmitBtn">保存</button>
    </div>`);
  const close = () => closeModal();
  $('#pwCancelBtn').onclick = close;
  const submit = async () => {
    const btn = $('#pwSubmitBtn'); btn.disabled = true;
    try {
      const codeEl = $('#pwCode');
      await api('api/password', {
        method: 'POST',
        body: { oldPassword: $('#pwOld').value, newPassword: $('#pwNew').value, code: codeEl ? codeEl.value.trim() : '' },
      });
      close(); toast('密码已修改，其它设备的登录态已失效');
    } catch (e) { btn.disabled = false; toast(e.message, 'err'); }
  };
  $('#pwSubmitBtn').onclick = submit;
  $('#pwNew').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
}

/* ---------------- 两步验证 ---------------- */
function twoFactorDot(enabled) {
  return enabled
    ? '<span class="status-inline"><span class="status-dot ok"></span>已启用</span>'
    : '<span class="status-inline"><span class="status-dot"></span>未启用</span>';
}

function tfaClearError() {
  const el = $('#tfaErr');
  if (el) { el.textContent = ''; el.classList.add('hidden'); }
}
function tfaError(msg) {
  const el = $('#tfaErr');
  if (el) { el.textContent = msg; el.classList.remove('hidden'); } else toast(msg, 'err');
}

// refresh2FAState 同步两步验证状态并刷新系统页的安全卡片。
async function refresh2FAState() {
  try {
    const st = await api('api/2fa');
    state.twoFactor = !!st.enabled;
    renderSecurityCard(st);
    return st;
  } catch (e) { return null; }
}

function renderSecurityCard(st) {
  const el = $('#secInfo');
  if (!el) return;
  el.innerHTML = `
    <div class="k">两步验证</div><div class="v">${twoFactorDot(st.enabled)}</div>
    <div class="k">恢复码</div><div class="v">${st.enabled ? `剩余 ${Number(st.recoveryLeft) || 0} 枚` : '启用后自动生成 10 枚'}</div>
    <div class="k">可信设备</div><div class="v">登录时勾选后 ${Number(st.deviceDays) || 30} 天内免动态码</div>
    <div class="k">会话保护</div><div class="v">登录态与浏览器绑定、7 天有效；改密码后其它设备自动下线</div>`;
}

async function open2FAModal() {
  let st = null;
  try { st = await api('api/2fa'); } catch (e) { toast(e.message, 'err'); return; }
  state.twoFactor = !!st.enabled;
  renderSecurityCard(st);
  render2FAStatus(st);
}

function render2FAStatus(st) {
  const enablePanel = `
    <div class="notice" style="margin-top:14px">启用后登录需输入验证器 App 生成的 6 位动态码，密码泄露也无法直接登录。</div>
    <div class="field" style="margin-top:14px"><label for="tfaPw">当前密码</label><input id="tfaPw" type="password" autocomplete="current-password" placeholder="验证身份后生成二维码"></div>
    <div id="tfaErr" class="notice err hidden"></div>
    <div class="btn-group"><button class="btn sm" id="tfaStartBtn">获取二维码</button></div>`;
  const managePanel = `
    <div class="btn-group" style="margin-top:16px">
      <button class="btn secondary sm" id="tfaRegenBtn">重新生成恢复码</button>
      <button class="btn danger sm" id="tfaDisableBtn">停用两步验证</button>
    </div>`;
  openModal(`
    <div class="modal-head"><h2>两步验证</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="kv">
      <div class="k">状态</div><div class="v">${twoFactorDot(st.enabled)}</div>
      <div class="k">恢复码</div><div class="v">${st.enabled ? `剩余 <b>${Number(st.recoveryLeft) || 0}</b> 枚` : '启用后自动生成 10 枚'}</div>
      <div class="k">可信设备</div><div class="v">登录时勾选“记住此设备”，${Number(st.deviceDays) || 30} 天内免动态码</div>
      <div class="k">账号</div><div class="v mono">${esc(st.account || '')}</div>
    </div>
    ${st.enabled ? managePanel : enablePanel}`);
  if (st.enabled) {
    $('#tfaRegenBtn').onclick = render2FARegen;
    $('#tfaDisableBtn').onclick = render2FADisable;
  } else {
    $('#tfaStartBtn').onclick = start2FASetup;
    $('#tfaPw').addEventListener('keydown', e => { if (e.key === 'Enter') start2FASetup(); });
  }
}

async function start2FASetup() {
  const pwEl = $('#tfaPw');
  const pw = pwEl ? pwEl.value : '';
  if (!pw) { tfaError('请输入当前密码'); return; }
  const btn = $('#tfaStartBtn');
  if (btn) btn.disabled = true;
  tfaClearError();
  try {
    const r = await api('api/2fa/setup', { method: 'POST', body: { password: pw } });
    render2FASetup(r);
  } catch (e) {
    tfaError(e.message);
    if (btn) btn.disabled = false;
  }
}

function render2FASetup(r) {
  openModal(`
    <div class="modal-head"><h2>绑定身份验证器</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="tfa-setup">
      <div class="qr"><img alt="两步验证二维码" src="${esc(r.qr)}"></div>
      <div class="tfa-setup-info">
        <p class="tfa-tip">使用 Google Authenticator、Microsoft Authenticator、1Password 等 App 扫描左侧二维码。</p>
        <div class="tfa-secret-label">无法扫码时手动输入密钥</div>
        <div class="tfa-secret mono" id="tfaSecret">${esc(r.secret)}</div>
        <button class="btn ghost sm" id="tfaCopySecret"><span data-icon="copy"></span>复制密钥</button>
      </div>
    </div>
    <div class="field" style="margin-top:16px">
      <label for="tfaCode">输入 App 显示的 6 位验证码</label>
      <input id="tfaCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456">
    </div>
    <div id="tfaErr" class="notice err hidden"></div>
    <div class="btn-group"><button class="btn sm" id="tfaEnableBtn">启用两步验证</button></div>`);
  renderIcons(dialogEl());
  $('#tfaCopySecret').onclick = () => copyText(r.secret);
  $('#tfaEnableBtn').onclick = enable2FA;
  $('#tfaCode').addEventListener('keydown', e => { if (e.key === 'Enter') enable2FA(); });
  setTimeout(() => { const el = $('#tfaCode'); if (el) el.focus(); }, 30);
}

async function enable2FA() {
  const codeEl = $('#tfaCode');
  const code = codeEl ? codeEl.value.trim() : '';
  if (!code) { tfaError('请输入验证器显示的 6 位验证码'); return; }
  const btn = $('#tfaEnableBtn');
  if (btn) btn.disabled = true;
  tfaClearError();
  try {
    const r = await api('api/2fa/enable', { method: 'POST', body: { code } });
    state.twoFactor = true;
    renderRecoveryCodes(r.recoveryCodes || [], '两步验证已启用');
    refresh2FAState();
  } catch (e) {
    tfaError(e.message);
    if (btn) btn.disabled = false;
  }
}

function renderRecoveryCodes(codes, title) {
  openModal(`
    <div class="modal-head"><h2>${esc(title)}</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="notice warn">恢复码只显示这一次，请立即保存到离线位置。每枚恢复码只能使用一次，用于验证器丢失时登录。</div>
    <div class="codes-grid mono">${codes.map(c => `<span>${esc(c)}</span>`).join('')}</div>
    <div class="btn-group" style="margin-top:14px">
      <button class="btn secondary sm" id="tfaCopyCodes"><span data-icon="copy"></span>复制全部</button>
      <button class="btn sm" id="tfaSavedBtn">我已保存</button>
    </div>`);
  renderIcons(dialogEl());
  $('#tfaCopyCodes').onclick = () => copyText(codes.join('\n'));
  $('#tfaSavedBtn').onclick = () => closeModal();
}

function render2FADisable() {
  openModal(`
    <div class="modal-head"><h2>停用两步验证</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="notice warn">停用后登录只需密码，所有可信设备令牌也会失效。</div>
    <div class="field"><label for="tfaPw">当前密码</label><input id="tfaPw" type="password" autocomplete="current-password"></div>
    <div class="field"><label for="tfaCode">动态验证码 / 恢复码</label><input id="tfaCode" inputmode="numeric" maxlength="20" autocomplete="one-time-code" placeholder="123456"></div>
    <div id="tfaErr" class="notice err hidden"></div>
    <div class="btn-group"><button class="btn danger sm" id="tfaDisableSubmit">确认停用</button></div>`);
  const submit = async () => {
    const btn = $('#tfaDisableSubmit');
    btn.disabled = true;
    tfaClearError();
    try {
      await api('api/2fa/disable', {
        method: 'POST',
        body: { password: $('#tfaPw').value, code: $('#tfaCode').value.trim() },
      });
      state.twoFactor = false;
      closeModal();
      toast('两步验证已停用');
      refresh2FAState();
    } catch (e) {
      tfaError(e.message);
      btn.disabled = false;
    }
  };
  $('#tfaDisableSubmit').onclick = submit;
}

function render2FARegen() {
  openModal(`
    <div class="modal-head"><h2>重新生成恢复码</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="notice warn">生成新恢复码后，旧恢复码立即失效。</div>
    <div class="field"><label for="tfaPw">当前密码</label><input id="tfaPw" type="password" autocomplete="current-password"></div>
    <div class="field"><label for="tfaCode">动态验证码 / 恢复码</label><input id="tfaCode" inputmode="numeric" maxlength="20" autocomplete="one-time-code" placeholder="123456"></div>
    <div id="tfaErr" class="notice err hidden"></div>
    <div class="btn-group"><button class="btn sm" id="tfaRegenSubmit">生成新恢复码</button></div>`);
  const submit = async () => {
    const btn = $('#tfaRegenSubmit');
    btn.disabled = true;
    tfaClearError();
    try {
      const r = await api('api/2fa/recovery', {
        method: 'POST',
        body: { password: $('#tfaPw').value, code: $('#tfaCode').value.trim() },
      });
      renderRecoveryCodes(r.recoveryCodes || [], '新的恢复码');
      refresh2FAState();
    } catch (e) {
      tfaError(e.message);
      btn.disabled = false;
    }
  };
  $('#tfaRegenSubmit').onclick = submit;
}

// 关于弹窗（原系统设置「关于」卡片收进用户菜单）
async function openAboutModal() {
  openModal(`
    <div class="modal-head"><h2>关于</h2><button class="modal-close" aria-label="关闭">×</button></div>
    <div class="kv" id="aboutInfo"><div class="k">加载中…</div><div class="v">—</div></div>`);
  try {
    const [sys, st] = await Promise.all([api('api/system'), api('api/settings')]);
    const p = sys.panel || {};
    const met = (sys.host && sys.host.metrics) || {};
    const el = $('#aboutInfo');
    if (el) el.innerHTML = `
      <div class="k">版本</div><div class="v mono">gost-webui ${esc(p.version || '')} (${esc(p.runtimeOS || '')}/${esc(p.runtimeArch || '')})</div>
      <div class="k">主机运行</div><div class="v">${fmtDuration(met.hostUptime)}</div>
      <div class="k">配置文件</div><div class="v mono">${esc(p.configFile || '')}</div>
      <div class="k">面板账号</div><div class="v mono">${esc(st.username || 'admin')}</div>
      <div class="k">项目地址</div><div class="v"><a href="https://github.com/baiduxc/Gost-webui" target="_blank" rel="noopener noreferrer">github.com/baiduxc/Gost-webui</a></div>`;
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- 添加/编辑节点 ---------------- */
const GOST_PROTOCOLS = [
  { value: 'http', label: 'HTTP', transport: 'tcp', auth: 'userpass' },
  { value: 'http2', label: 'HTTP/2', transport: 'http2', auth: 'userpass' },
  { value: 'socks4', label: 'SOCKS4', transport: 'tcp', auth: 'user' },
  { value: 'socks4a', label: 'SOCKS4A', transport: 'tcp', auth: 'user' },
  { value: 'socks5', label: 'SOCKS5', transport: 'tcp', auth: 'userpass' },
  { value: 'ss', label: 'Shadowsocks TCP', transport: 'tcp', auth: 'ss' },
  { value: 'ssu', label: 'Shadowsocks UDP', transport: 'udp', auth: 'ss' },
  { value: 'sni', label: 'SNI 透明代理', transport: 'tcp', auth: 'none' },
  { value: 'relay', label: 'GOST Relay', transport: 'tcp', auth: 'userpass' },
];
const GOST_TRANSPORTS = [
  { value: 'tcp', label: 'TCP', network: 'tcp' },
  { value: 'mtcp', label: 'Multiplex TCP', network: 'tcp' },
  { value: 'udp', label: 'UDP', network: 'udp' },
  { value: 'tls', label: 'TLS', network: 'tcp' },
  { value: 'dtls', label: 'DTLS（客户端需证书）', network: 'udp' },
  { value: 'mtls', label: 'Multiplex TLS', network: 'tcp' },
  { value: 'ws', label: 'WebSocket', network: 'tcp', path: true },
  { value: 'wss', label: 'WebSocket TLS', network: 'tcp', path: true },
  { value: 'mws', label: 'Multiplex WebSocket', network: 'tcp', path: true },
  { value: 'mwss', label: 'Multiplex WebSocket TLS', network: 'tcp', path: true },
  { value: 'h2', label: 'HTTP/2 TLS', network: 'tcp', path: true },
  { value: 'h2c', label: 'HTTP/2 Cleartext', network: 'tcp', path: true },
  { value: 'http2', label: 'HTTP/2 Proxy Channel', network: 'tcp' },
  { value: 'grpc', label: 'gRPC', network: 'tcp', path: true },
  { value: 'pht', label: 'HTTP Tunnel', network: 'tcp' },
  { value: 'phts', label: 'HTTPS Tunnel', network: 'tcp' },
  { value: 'ssh', label: 'SSH', network: 'tcp' },
  { value: 'sshd', label: 'SSHD', network: 'tcp' },
  { value: 'kcp', label: 'KCP', network: 'udp' },
  { value: 'quic', label: 'QUIC', network: 'udp' },
  { value: 'h3', label: 'HTTP/3', network: 'udp' },
  { value: 'http3', label: 'HTTP/3 Proxy Channel', network: 'udp' },
  { value: 'wt', label: 'WebTransport', network: 'udp' },
  { value: 'ohttp', label: 'HTTP Obfuscation', network: 'tcp' },
  { value: 'otls', label: 'TLS Obfuscation', network: 'tcp' },
  { value: 'icmp', label: 'ICMPv4（本机 / 特权）', network: 'raw', localOnly: true },
  { value: 'icmp6', label: 'ICMPv6（本机 / 特权）', network: 'raw', localOnly: true },
  { value: 'ftcp', label: 'Fake TCP（本机 / 特权）', network: 'raw', localOnly: true },
];
const gostProtocol = value => GOST_PROTOCOLS.find(x => x.value === value) || GOST_PROTOCOLS[5];
const gostTransport = value => GOST_TRANSPORTS.find(x => x.value === value) || GOST_TRANSPORTS[0];

async function openNodeForm(node) {
  if (state.realityAvailable === undefined) {
    try { state.realityAvailable = (await api('api/reality/available')).available; }
    catch (e) { state.realityAvailable = false; }
  }
  const isEdit = !!node;
  const q = (node && node.quota) || { enabled: false, period: 'monthly', bytes: 0, direction: 'total' };
  const rate = (node && node.rate) || { enabled: false, inBps: 0, outBps: 0 };
  const isGost = !!(node && node.mode === 'gost');
  const isReality = !!(node && node.mode === 'reality');
  const initMode = isReality ? 'reality' : (isGost ? 'gost' : 'link');
  const rv = (v) => esc(isReality && node ? (node[v] || '') : '');
  const ipm = (isReality && node && node.realityIpMode) || 'auto';
  const rom = (isReality && node && node.realityOutMode) || 'auto';
  const gp = (isGost && node.gostProtocol) || 'ss';
  const gt = (isGost && node.gostTransport) || gostProtocol(gp).transport;
  const gl = isGost ? !!node.gostLocal : true;
  const gc = (isGost && node.gostCipher) || 'aes-256-gcm';
  const cipherOpt = (v) => `<option value="${v}"${gc === v ? ' selected' : ''}>${v}</option>`;
  const protocolOpts = GOST_PROTOCOLS.map(x => `<option value="${x.value}"${gp === x.value ? ' selected' : ''}>${x.label}</option>`).join('');
  const transportOpts = GOST_TRANSPORTS.map(x => `<option value="${x.value}"${gt === x.value ? ' selected' : ''}>${x.label}</option>`).join('');

  openModal(`
    <h2>${isEdit ? '编辑节点' : '添加节点'}</h2>

    <div class="tabs" id="nodeModeTabs" style="margin-bottom:16px">
      <button type="button" data-mode="link" class="${initMode === 'link' ? 'active' : ''}">粘贴链接</button>
      <button type="button" data-mode="gost" class="${initMode === 'gost' ? 'active' : ''}">GOST 体系</button>${state.realityAvailable || isReality ? `
      <button type="button" data-mode="reality" class="${initMode === 'reality' ? 'active' : ''}">VLESS + REALITY</button>` : ''}
    </div>

    <div id="modeLink" class="${initMode === 'link' ? '' : 'hidden'}">
    <div class="field">
      <label>落地机 v2rayN 链接</label>
      <textarea id="f-link" placeholder="粘贴 vmess:// / vless:// / trojan:// / ss:// / hysteria2:// / tuic:// 链接">${esc(!isGost && node ? node.landingLink : '')}</textarea>
      <div class="hint">粘贴落地机节点的分享链接，面板自动解析协议、地址与鉴权参数</div>
      <div class="btn-group" style="margin-top:12px">
        <button class="btn secondary sm" id="testBtn">测试落地机连通性</button>
        <span class="hint" id="testResult" style="margin:0"></span>
      </div>
    </div>
    <div id="parseBox"></div>
    </div>

    <div id="modeGost" class="${initMode === 'gost' ? '' : 'hidden'}">
      <div class="notice" id="gostModeNotice">GOST 原生落地支持本机直接运行，也支持远程落地后由当前服务器中转。代理协议与传输通道可独立组合。</div>
      <div class="row">
        <div class="field">
          <label>落地位置</label>
          <select id="f-gost-location">
            <option value="local" ${gl ? 'selected' : ''}>本机 · 由当前面板直接运行</option>
            <option value="remote" ${!gl ? 'selected' : ''}>远程落地机 · 当前服务器中转</option>
          </select>
        </div>
        <div class="field">
          <label>代理协议</label>
          <select id="f-gost-protocol">${protocolOpts}</select>
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label>传输通道</label>
          <select id="f-gost-transport">${transportOpts}</select>
        </div>
        <div class="field" id="gostPathField">
          <label>通道路径</label>
          <input id="f-gost-path" type="text" value="${esc(isGost ? node.gostPath || '' : '')}" placeholder="如 /gost（留空使用 GOST 默认值）">
        </div>
      </div>
      <div class="row" id="gostRemoteFields">
        <div class="field">
          <label>远程落地机公网 IP / 域名</label>
          <input id="f-gost-host" type="text" value="${esc(isGost && !gl ? node.targetHost : '')}" placeholder="如 1.2.3.4 或 land.example.com">
        </div>
        <div class="field">
          <label>远程落地机端口</label>
          <input id="f-gost-port" type="number" min="1" max="65535" value="${isGost && !gl ? node.targetPort : ''}" placeholder="如 8388">
        </div>
      </div>
      <div class="row" id="gostSSAuth">
        <div class="field">
          <label>Shadowsocks 加密方式</label>
          <select id="f-gost-cipher">
            ${cipherOpt('aes-256-gcm')}
            ${cipherOpt('aes-128-gcm')}
            ${cipherOpt('chacha20-ietf-poly1305')}
          </select>
        </div>
        <div class="field">
          <label>密码</label>
          <div class="row tight">
            <input id="f-gost-ss-pass" type="text" value="${esc(isGost ? node.gostPassword : '')}" placeholder="留空自动生成">
            <button class="btn secondary sm" id="gostSSRandBtn" type="button" style="flex:0 0 auto">随机</button>
          </div>
        </div>
      </div>
      <div class="row" id="gostUserAuth">
        <div class="field">
          <label>用户名</label>
          <input id="f-gost-user" type="text" value="${esc(isGost ? node.gostUsername || '' : '')}" placeholder="留空使用 gost">
        </div>
        <div class="field" id="gostPasswordField">
          <label>密码</label>
          <div class="row tight">
            <input id="f-gost-pass" type="text" value="${esc(isGost ? node.gostPassword : '')}" placeholder="留空自动生成">
            <button class="btn secondary sm" id="gostRandBtn" type="button" style="flex:0 0 auto">随机</button>
          </div>
        </div>
      </div>
      <div class="notice" id="gostComboHint"></div>
    </div>

    <div id="modeReality" class="${initMode === 'reality' ? '' : 'hidden'}">
      <div class="notice">REALITY 由本机 sing-box 进程承载：伪装成目标网站 TLS 握手，无证书、抗探测。监听端口即客户端连接端口。</div>
      <div class="field">
        <label>伪装域名（SNI / 握手目标）</label>
        <input id="f-reality-sni" type="text" value="${rv('realitySni')}" placeholder="如 www.microsoft.com（必须支持 TLS1.3，客户端 SNI 与伪装目标一致）">
        <div class="hint">建议使用大型站点（微软/苹果/亚马逊等），不要用被墙的域名</div>
      </div>
      <div class="field">
        <label>连接地址族</label>
        <select id="f-reality-ipmode">
          <option value="auto"${ipm === 'auto' ? ' selected' : ''}>自动 · IPv4/IPv6 双栈（默认）</option>
          <option value="ipv4"${ipm === 'ipv4' ? ' selected' : ''}>仅 IPv4（监听 0.0.0.0）</option>
          <option value="ipv6"${ipm === 'ipv6' ? ' selected' : ''}>仅 IPv6（监听 ::，客户端经 IPv6 连入）</option>
        </select>
        <div class="hint" id="realityIpModeHint"></div>
      </div>
      <div class="field">
        <label>出站网络模式</label>
        <select id="f-reality-outmode">
          <option value="auto"${rom === 'auto' ? ' selected' : ''}>自动双栈（默认）</option>
          <option value="prefer_ipv6"${rom === 'prefer_ipv6' ? ' selected' : ''}>优先 IPv6（保留 IPv4 回退）</option>
        </select>
        <div class="hint">服务器访问支持 IPv6 的目标时优先走 IPv6；IPv6 不可用或目标不支持时仍回退 IPv4。仅影响服务器到目标网站的出站，不改变客户端入站方式。</div>
      </div>
      <div class="field">
        <label>连接域名 / 地址（可选）</label>
        <input id="f-reality-host" type="text" value="${rv('realityHost')}" placeholder="如 relay.example.com，留空使用全局服务器地址">
        <div class="hint">优先用于客户端链接、二维码和订阅；IP 被封后只需修改 DNS 解析，无需重新分发链接。REALITY 不能经过 CDN，域名请设为 DNS only；仅 IPv6 模式建议只配置 AAAA 记录。</div>
      </div>
      <div class="row">
        <div class="field">
          <label>UUID</label>
          <div class="row tight">
            <input id="f-reality-uuid" type="text" value="${rv('realityUuid')}" placeholder="点击右侧按钮生成">
            <button class="btn secondary sm" id="realityUuidBtn" type="button" style="flex:0 0 auto" title="仅生成 UUID">生成</button>
          </div>
        </div>
        <div class="field">
          <label>Short ID</label>
          <input id="f-reality-sid" type="text" value="${rv('realityShortId')}" placeholder="8 位 hex">
        </div>
      </div>
      <div class="field">
        <label>REALITY 密钥对</label>
        <input id="f-reality-pub" type="text" value="${rv('realityPub')}" placeholder="公钥（pbk，下发给客户端）" readonly>
        <input id="f-reality-priv" type="hidden" value="${rv('realityPriv')}">
        <div class="btn-group" style="margin-top:8px">
          <button class="btn secondary sm" id="realityGenBtn" type="button">生成密钥对 / UUID / ShortID</button>
          <span class="hint" id="realityGenHint" style="margin:0">${isReality ? '编辑时留空表示保留现有凭据' : ''}</span>
        </div>
      </div>
      <div class="hint" style="margin-top:4px">REALITY 节点支持流量统计与配额（超限自动停实例、恢复周期自动拉起）；限速与并发限制暂不支持。</div>
    </div>

    <div class="row">
      <div class="field">
        <label>监听端口</label>
        <div class="row tight">
          <input id="f-port" type="number" min="1" max="65535" value="${node ? node.listenPort : ''}" placeholder="留空自动分配">
          <button class="btn secondary sm" id="randPortBtn" style="flex:0 0 auto">随机</button>
        </div>
      </div>
      <div class="field">
        <label>备注名</label>
        <input id="f-name" type="text" value="${esc(node ? node.name : '')}" placeholder="默认取链接备注">
      </div>
    </div>

    <div class="field" id="udpField">
      <label class="switch"><input type="checkbox" id="f-udp" ${node && node.udp ? 'checked' : ''}><span class="track"></span>
        <span><span class="txt" id="udpTitle">同时转发 UDP</span><span class="desc" id="udpDesc">hysteria2 / tuic / KCP / QUIC 等协议必须开启</span></span></label>
    </div>

    <details id="advOverride" class="${initMode === 'link' ? '' : 'hidden'}">
      <summary class="hint" style="cursor:pointer">高级：SNI / Host 覆盖（一般无需修改）</summary>
      <div class="row" style="margin-top:12px">
        <div class="field"><label>SNI 覆盖</label><input id="f-sni" type="text" value="${esc(node ? node.sni || '' : '')}" placeholder="留空自动"></div>
        <div class="field"><label>Host 覆盖</label><input id="f-host" type="text" value="${esc(node ? node.host || '' : '')}" placeholder="留空自动"></div>
      </div>
    </details>

    <div class="section-label">流量限制</div>
    <div class="field">
      <label class="switch"><input type="checkbox" id="f-quota" ${q.enabled ? 'checked' : ''}><span class="track"></span>
        <span><span class="txt">启用流量配额</span><span class="desc">达到额度后自动暂停该节点，进入新周期自动恢复</span></span></label>
    </div>
    <div id="quotaBox" class="${q.enabled ? '' : 'hidden'}">
      <div class="row">
        <div class="field"><label>周期</label>
          <select id="f-period">
            <option value="daily" ${q.period === 'daily' ? 'selected' : ''}>每日重置</option>
            <option value="monthly" ${q.period === 'monthly' ? 'selected' : ''}>每月重置</option>
            <option value="total" ${q.period === 'total' ? 'selected' : ''}>总量（不重置）</option>
          </select>
        </div>
        <div class="field"><label>额度</label>
          <div class="row tight quota-row">
            <input id="f-quotaSize" type="number" min="0" step="0.1" value="${q.bytes ? (q.bytes / Math.pow(1024, 3)).toFixed(2) : ''}" placeholder="如 100">
            <select id="f-quotaUnit" style="flex:0 0 74px">
              <option value="1024">GB</option>
              <option value="1048576">TB</option>
              <option value="1">MB</option>
            </select>
          </div>
        </div>
        <div class="field"><label>计数方向</label>
          <select id="f-direction">
            <option value="total" ${q.direction === 'total' ? 'selected' : ''}>双向合计</option>
            <option value="in" ${q.direction === 'in' ? 'selected' : ''}>仅上行</option>
            <option value="out" ${q.direction === 'out' ? 'selected' : ''}>仅下行</option>
          </select>
        </div>
      </div>
    </div>

    <div id="rateConnSection">
    <div class="section-label">限速与连接数</div>
    <div class="field">
      <label class="switch"><input type="checkbox" id="f-rate" ${rate.enabled ? 'checked' : ''}><span class="track"></span>
        <span><span class="txt">启用限速</span><span class="desc">按节点限制上下行速率</span></span></label>
    </div>
    <div id="rateBox" class="${rate.enabled ? '' : 'hidden'}">
      <div class="row">
        <div class="field"><label>上行限速（Mbps）</label><input id="f-rateIn" type="number" min="0" step="0.1" value="${rate.inBps ? (rate.inBps * 8 / 1e6).toFixed(1) : ''}" placeholder="不限填 0"></div>
        <div class="field"><label>下行限速（Mbps）</label><input id="f-rateOut" type="number" min="0" step="0.1" value="${rate.outBps ? (rate.outBps * 8 / 1e6).toFixed(1) : ''}" placeholder="不限填 0"></div>
      </div>
    </div>
    <div class="field">
      <label>最大并发连接数（0 表示不限）</label>
      <input id="f-connLimit" type="number" min="0" value="${node ? node.connLimit || 0 : 0}">
    </div>
    </div>

    <div class="modal-actions">
      <button class="btn secondary" type="button" data-close>取消</button>
      <button class="btn" id="saveNodeBtn">${isEdit ? '保存修改' : '创建节点'}</button>
    </div>
  `, true);

  $('#f-link').addEventListener('input', debounce(() => parseLink(true), 500));
  const updateGostFields = (resetTransport = false) => {
    const proto = gostProtocol($('#f-gost-protocol').value);
    if (resetTransport) $('#f-gost-transport').value = proto.transport;
    const transport = gostTransport($('#f-gost-transport').value);
    const local = $('#f-gost-location').value === 'local';
    const isSS = proto.auth === 'ss';
    const channelAuth = transport.value === 'ssh' || transport.value === 'sshd';
    const needsUser = !isSS && (proto.auth !== 'none' || channelAuth);

    $('#gostRemoteFields').classList.toggle('hidden', local);
    $('#gostSSAuth').classList.toggle('hidden', !isSS);
    $('#gostUserAuth').classList.toggle('hidden', !needsUser);
    $('#gostPasswordField').classList.toggle('hidden', proto.auth === 'user' && !channelAuth);
    $('#gostPathField').classList.toggle('hidden', !transport.path);

    const udpAddon = proto.value === 'ss' && transport.network === 'tcp';
    $('#udpField').classList.toggle('hidden', !udpAddon);
    if (!udpAddon) $('#f-udp').checked = false;
    $('#udpTitle').textContent = '同时提供 Shadowsocks UDP';
    $('#udpDesc').textContent = '在同一端口额外启动 SSU 服务；TCP 与 UDP 可同时使用';

    const warnings = [];
    if (transport.localOnly && !local) warnings.push(`${transport.label} 使用原始网络报文，只支持本机落地`);
    if (transport.localOnly) warnings.push('运行需要 root 或 CAP_NET_RAW 权限');
    if (transport.value === 'dtls') warnings.push('GOST DTLS 客户端还需自行配置 certFile / keyFile');
    if (transport.value === 'udp' && !['ssu', 'relay'].includes(proto.value)) warnings.push('UDP 通道只支持 Shadowsocks UDP 或 GOST Relay');
    if (proto.value === 'http2' && transport.value !== 'http2') warnings.push('HTTP/2 代理协议必须使用 HTTP/2 Proxy Channel');
    if (isSS && channelAuth) warnings.push('Shadowsocks 与 SSH/SSHD 不能共用一组认证信息');
    const where = local ? '服务将直接加入当前面板管理的 GOST 进程' : `当前服务器将按 ${transport.network.toUpperCase()} 原样中转到远程落地`;
    const authText = proto.auth === 'none' && !channelAuth ? '该协议本身不提供账号认证，请配合防火墙限制来源' : '凭据留空时由后端自动生成';
    $('#gostComboHint').className = `notice${warnings.length ? ' warn' : ''}`;
    $('#gostComboHint').innerHTML = `${esc(where)}。${esc(authText)}。${warnings.length ? '<br><b>' + esc(warnings.join('；')) + '</b>' : ''}`;
  };
  const updateModeUI = () => {
    const mode = $('#nodeModeTabs button.active')?.dataset.mode || 'link';
    if (mode === 'reality') {
      $('#udpField').classList.add('hidden');
      $('#rateConnSection').classList.add('hidden');
      return;
    }
    $('#rateConnSection').classList.remove('hidden');
    if (mode === 'gost') {
      updateGostFields(false);
    } else {
      $('#udpField').classList.remove('hidden');
      $('#udpField').classList.remove('hidden');
      $('#udpTitle').textContent = '同时转发 UDP';
      $('#udpDesc').textContent = 'hysteria2 / tuic / KCP / QUIC 等协议必须开启';
    }
  };
  $$('#nodeModeTabs button').forEach(b => {
    b.onclick = () => {
      const mode = b.dataset.mode;
      $$('#nodeModeTabs button').forEach(x => x.classList.toggle('active', x === b));
      const isLink = mode === 'link';
      $('#modeLink').classList.toggle('hidden', !isLink);
      $('#advOverride').classList.toggle('hidden', !isLink);
      $('#modeGost').classList.toggle('hidden', mode !== 'gost');
      const mr = $('#modeReality'); if (mr) mr.classList.toggle('hidden', mode !== 'reality');
      updateModeUI();
    };
  });
  const ru = $('#realityUuidBtn');
  if (ru) ru.onclick = async () => {
    try {
      const c = await api('api/reality/credential', { method: 'POST' });
      $('#f-reality-uuid').value = c.uuid;
      toast('已生成新 UUID');
    } catch (e) { toast(e.message, 'err'); }
  };
  const rg = $('#realityGenBtn');
  if (rg) rg.onclick = async () => {
    try {
      const c = await api('api/reality/credential', { method: 'POST' });
      $('#f-reality-uuid').value = c.uuid;
      $('#f-reality-sid').value = c.shortId;
      $('#f-reality-pub').value = c.pubKey;
      $('#f-reality-priv').value = c.privKey;
      $('#realityGenHint').textContent = '已生成，保存前请勿再次点击（会更换全部凭据）';
    } catch (e) { toast(e.message, 'err'); }
  };
  const ipmSel = $('#f-reality-ipmode');
  if (ipmSel) {
    const ipmHint = () => {
      const v = ipmSel.value;
      $('#realityIpModeHint').textContent = v === 'ipv6'
        ? '客户端需通过 IPv6 连入：订阅/二维码会使用服务器的公网 IPv6 地址（探测不到时回退到当前服务器地址）。请确认服务器已有 IPv6 且防火墙放行。'
        : v === 'ipv4'
          ? '只监听 IPv4（0.0.0.0），IPv6 客户端将无法连入。'
          : '双栈监听，客户端使用面板探测/配置的服务器地址（一般为 IPv4）。';
    };
    ipmSel.onchange = ipmHint;
    ipmHint();
  }
  $('#f-gost-location').onchange = () => updateGostFields(false);
  $('#f-gost-protocol').onchange = () => updateGostFields(true);
  $('#f-gost-transport').onchange = () => updateGostFields(false);
  $('#gostSSRandBtn').onclick = () => { $('#f-gost-ss-pass').value = randPass(20); };
  $('#gostRandBtn').onclick = () => { $('#f-gost-pass').value = randPass(20); };
  $('#randPortBtn').onclick = async () => {
    try { const r = await api('api/ports/free'); $('#f-port').value = r.port; }
    catch (e) { toast(e.message, 'err'); }
  };
  $('#f-quota').onchange = e => $('#quotaBox').classList.toggle('hidden', !e.target.checked);
  $('#f-rate').onchange = e => $('#rateBox').classList.toggle('hidden', !e.target.checked);
  $('#testBtn').onclick = async () => {
    const el = $('#testResult');
    const info = state.lastParsed && state.lastParsed.raw === $('#f-link').value.trim()
      ? state.lastParsed : await parseLink(false);
    if (!info) { el.textContent = '请先粘贴可解析的链接'; return; }
    el.textContent = '测试中…';
    try {
      const r = await api('api/test-connect', { method: 'POST', body: { host: info.host, port: info.port } });
      el.textContent = r.ok ? `落地机可达，延迟 ${r.latencyMs} ms` : `不可达：${r.error}`;
      el.className = r.ok ? 'hint' : 'hint error-text';
    } catch (e) { el.textContent = e.message; el.className = 'hint error-text'; }
  };
  updateModeUI();
  if (node && initMode === 'link') parseLink(false);
  $('#saveNodeBtn').onclick = () => saveNode(node);
}

// randPass 生成前端展示用的随机密码（留空时后端也会自动生成）。
function randPass(n) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const buf = new Uint32Array(n);
  (window.crypto || window.msCrypto).getRandomValues(buf);
  let s = '';
  for (let i = 0; i < n; i++) s += alphabet[buf[i] % alphabet.length];
  return s;
}

function debounce(fn, ms) {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function parseLink(autofill) {
  const link = $('#f-link').value.trim();
  const box = $('#parseBox');
  if (!link) { box.innerHTML = ''; return null; }
  try {
    const info = await api('api/parse', { method: 'POST', body: { link } });
    state.lastParsed = info;
    box.innerHTML = `<div class="notice">已解析：<b>${esc(info.scheme)}</b> · ${esc(info.host)}:${info.port}
      · 传输 ${esc(info.transport)}${info.tls ? ' + TLS' : ''}${info.udp ? ' · UDP' : ''}${info.name ? ' · 备注 ' + esc(info.name) : ''}</div>`;
    if (autofill) {
      $('#f-udp').checked = !!info.udp;
      if (!$('#f-name').value) $('#f-name').value = (info.name || info.host) + '-节点';
    }
    return info;
  } catch (e) {
    box.innerHTML = `<div class="notice err">${esc(e.message)}</div>`;
    return null;
  }
}

async function saveNode(node) {
  const btn = $('#saveNodeBtn');
  const activeTab = $('#nodeModeTabs button.active');
  const mode = activeTab ? activeTab.dataset.mode : 'link';
  const quotaEnabled = $('#f-quota').checked;
  const quotaSize = parseFloat($('#f-quotaSize').value || '0');
  const quotaUnit = parseInt($('#f-quotaUnit').value || '1024', 10);
  const rateEnabled = $('#f-rate').checked;
  const rateIn = parseFloat($('#f-rateIn').value || '0');
  const rateOut = parseFloat($('#f-rateOut').value || '0');
  if (quotaEnabled && !(quotaSize > 0)) { toast('请填写有效的流量额度', 'err'); return; }

  const quota = {
    enabled: quotaEnabled,
    period: $('#f-period').value,
    bytes: quotaEnabled ? Math.round(quotaSize * quotaUnit * 1024 * 1024) : 0,
    direction: $('#f-direction').value,
  };
  const rate = {
    enabled: rateEnabled,
    inBps: rateEnabled ? Math.round(rateIn * 1e6 / 8) : 0,
    outBps: rateEnabled ? Math.round(rateOut * 1e6 / 8) : 0,
  };
  const common = {
    name: $('#f-name').value.trim(),
    listenPort: parseInt($('#f-port').value || '0', 10) || 0,
    udp: $('#f-udp').checked,
    connLimit: parseInt($('#f-connLimit').value || '0', 10) || 0,
    quota,
    rate,
  };

  let body;
  if (mode === 'gost') {
    const local = $('#f-gost-location').value === 'local';
    const proto = $('#f-gost-protocol').value;
    const transport = gostTransport($('#f-gost-transport').value);
    const th = $('#f-gost-host').value.trim();
    const tp = parseInt($('#f-gost-port').value || '0', 10) || 0;
    if (!local && !th) { toast('请填写远程落地机公网 IP / 域名', 'err'); return; }
    if (!local && !(tp > 0 && tp <= 65535)) { toast('请填写有效的远程落地机端口', 'err'); return; }
    if (!local && transport.localOnly) { toast(`${transport.label} 只能作为本机落地`, 'err'); return; }
    if (transport.value === 'udp' && !['ssu', 'relay'].includes(proto)) { toast('UDP 通道只支持 Shadowsocks UDP 或 GOST Relay', 'err'); return; }
    if (proto === 'http2' && transport.value !== 'http2') { toast('HTTP/2 代理协议必须使用 HTTP/2 Proxy Channel', 'err'); return; }
    if (['ss', 'ssu'].includes(proto) && ['ssh', 'sshd'].includes(transport.value)) { toast('Shadowsocks 不能与 SSH/SSHD 通道组合', 'err'); return; }
    body = Object.assign({
      mode: 'gost',
      gostLocal: local,
      targetHost: local ? '' : th,
      targetPort: local ? 0 : tp,
      gostProtocol: proto,
      gostTransport: transport.value,
      gostUsername: $('#f-gost-user').value.trim(),
      gostCipher: $('#f-gost-cipher').value,
      gostPassword: ['ss', 'ssu'].includes(proto) ? $('#f-gost-ss-pass').value.trim() : $('#f-gost-pass').value.trim(),
      gostPath: $('#f-gost-path').value.trim(),
    }, common);
  } else if (mode === 'reality') {
    const sni = $('#f-reality-sni').value.trim();
    if (!sni) { toast('请填写伪装域名', 'err'); return; }
    body = Object.assign({
      mode: 'reality',
      udp: false,
      realitySni: sni,
      realityUuid: $('#f-reality-uuid').value.trim(),
      realityShortId: $('#f-reality-sid').value.trim(),
      realityPub: $('#f-reality-pub').value.trim(),
      realityPriv: $('#f-reality-priv').value.trim(),
      realityIpMode: $('#f-reality-ipmode').value,
      realityOutMode: $('#f-reality-outmode').value,
      realityHost: $('#f-reality-host').value.trim(),
    }, Object.assign({}, common, { udp: false }));
  } else {
    const link = $('#f-link').value.trim();
    if (!link) { toast('请填写落地机链接', 'err'); return; }
    body = Object.assign({
      mode: 'link',
      link,
      sni: $('#f-sni').value.trim(),
      host: $('#f-host').value.trim(),
    }, common);
  }
  btn.disabled = true;
  try {
    const saved = node
      ? await api(`api/nodes/${node.id}`, { method: 'PUT', body })
      : await api('api/nodes', { method: 'POST', body });
    toast(node ? '已保存' : '节点已创建');
    await refreshAll();
    openLinkModal(saved);
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; }
}

/* ---------------- 链接 / 详情 ---------------- */
async function openLinkModal(node) {
  let r = null;
  try { r = await api(`api/nodes/${node.id}/link`); } catch (e) { toast(e.message, 'err'); return; }
  const gostNative = node.mode === 'gost' && !(['ss'].includes(node.gostProtocol || 'ss') && (node.gostTransport || 'tcp') === 'tcp');
  const shownHost = r.host && r.host.includes(':') ? `[${r.host}]` : r.host;
  openModal(`
    <button class="modal-close" type="button">×</button>
    <h2>客户端链接 · ${esc(node.name)}</h2>
    ${state.publicHostPrivate ? `<div class="notice warn">当前服务器地址 ${esc(r.host)} 是内网地址，客户端无法连接，请到「系统设置」填写公网 IP 或域名。</div>` : ''}
    <div class="notice">${gostNative ? '把下面地址用作 GOST 客户端的上游节点（<span class="mono">gost -F 地址</span>）' : '把下面链接导入兼容客户端'}，连接地址为本服务器 <b>${esc(shownHost)}:${r.port}</b>。</div>
    <div class="code-box" id="linkText">${esc(r.url)}</div>
    <div class="link-grid">
      <div>
        <button class="btn glow-btn" id="copyLinkBtn" type="button">${icon('copy')} 复制链接</button>
        <div class="hint" style="margin-top:8px">复制后粘贴到客户端</div>
      </div>
      <div>
        <div class="qr"><img src="${BASE}api/nodes/${node.id}/qrcode?t=${Date.now()}" alt="二维码"></div>
        <div class="hint" style="text-align:center;margin-top:6px">扫码导入</div>
      </div>
    </div>
    ${node.mode === 'gost' ? '<div id="deployBox"></div>' : ''}
  `);
  $('#copyLinkBtn').onclick = () => copyText(r.url);
  if (node.mode === 'gost') renderDeploy(node, '#deployBox');
}

// renderDeploy 拉取并渲染 GOST 体系节点的落地机部署命令与步骤。
async function renderDeploy(node, sel) {
  const box = $(sel);
  if (!box) return;
  box.innerHTML = '<div class="loading">加载落地机部署命令…</div>';
  let d;
  try { d = await api(`api/nodes/${node.id}/deploy`); }
  catch (e) { box.innerHTML = `<div class="notice err">${esc(e.message)}</div>`; return; }
  if (d.managed) {
    box.innerHTML = `
      <div class="section-label">本机落地（GOST 体系）</div>
      <div class="notice">该服务已由当前面板直接管理，无需另装或另起 GOST。协议 <b>${esc(d.protocol.toUpperCase())}</b> · 通道 <b>${esc(d.transport.toUpperCase())}</b> · 端口 <b>${d.port}</b>。</div>
      <div class="notice" style="margin-top:12px">${(d.steps || []).map(s => esc(s)).join('<br>')}</div>
      <details style="margin-top:16px">
        <summary class="hint" style="cursor:pointer">查看面板生成的服务配置</summary>
        <pre class="code-box command-block" style="margin-top:10px"><code>${esc(d.config)}</code></pre>
      </details>`;
    return;
  }
  box.innerHTML = `
    <div class="section-label">远程落地机部署（GOST 体系）</div>
    <div class="notice">在远程落地机运行 GOST 服务。协议 <b>${esc(d.protocol.toUpperCase())}</b> · 通道 <b>${esc(d.transport.toUpperCase())}</b> · 端口 <b>${d.port}</b>${d.udp ? ' · 附加 SSU' : ''}。</div>
    <div class="hint" style="margin-top:12px">操作步骤</div>
    <div class="notice">${(d.steps || []).map(s => esc(s)).join('<br>')}</div>

    <div class="hint" style="margin-top:16px">① 安装 GOST · 方式一：下载预编译二进制（自动识别架构）</div>
    <pre class="code-box command-block"><code>${esc(d.installBinaryCmd)}</code></pre>
    <button class="btn secondary sm" type="button" id="copyInstallBinBtn" style="margin-top:8px">${icon('copy')} 复制</button>

    <div class="hint" style="margin-top:16px">① 安装 GOST · 方式二：官方安装脚本</div>
    <pre class="code-box command-block"><code>${esc(d.installScriptCmd)}</code></pre>
    <button class="btn secondary sm" type="button" id="copyInstallScriptBtn" style="margin-top:8px">${icon('copy')} 复制</button>

    <div class="hint" style="margin-top:16px">② 保存代理服务配置到 ${esc(d.confPath)}</div>
    <pre class="code-box command-block"><code>${esc(d.saveCommand)}</code></pre>
    <button class="btn secondary sm" type="button" id="copySaveBtn" style="margin-top:8px">${icon('copy')} 复制</button>

    <div class="hint" style="margin-top:16px">③ 注册为 systemd 后台服务（自动后台运行 + 开机自启）</div>
    <pre class="code-box command-block"><code>${esc(d.serviceCommand)}</code></pre>
    <button class="btn secondary sm" type="button" id="copyServiceBtn" style="margin-top:8px">${icon('copy')} 复制</button>

    <div class="hint" style="margin-top:16px">（可选）前台临时运行，用于快速测试</div>
    <pre class="code-box command-block"><code>${esc(d.runCommand)}</code></pre>
    <button class="btn secondary sm" type="button" id="copyRunBtn" style="margin-top:8px">${icon('copy')} 复制</button>
  `;
  $('#copyInstallBinBtn').onclick = () => copyText(d.installBinaryCmd);
  $('#copyInstallScriptBtn').onclick = () => copyText(d.installScriptCmd);
  $('#copySaveBtn').onclick = () => copyText(d.saveCommand);
  $('#copyServiceBtn').onclick = () => copyText(d.serviceCommand);
  $('#copyRunBtn').onclick = () => copyText(d.runCommand);
}

async function openDetail(node) {
  openModal(`
    <button class="modal-close" type="button">×</button>
    <h2>${esc(node.name)}</h2>
    <div id="detailBody"><div class="loading">加载中…</div></div>
    <div class="modal-actions">
      <button class="btn secondary" id="d-reset" type="button"><span data-icon="reset"></span>重置流量</button>
      <button class="btn secondary" id="d-edit" type="button"><span data-icon="edit"></span>编辑</button>
      <button class="btn" id="d-copy" type="button"><span data-icon="copy"></span>复制链接</button>
    </div>
  `, true);
  UI.bindAll(dialogEl());
  $('#d-edit').onclick = () => openNodeForm(node);
  $('#d-copy').onclick = async () => {
    const r = await api(`api/nodes/${node.id}/link`).catch(e => { toast(e.message, 'err'); return null; });
    if (r && r.url) copyText(r.url);
  };
  $('#d-reset').onclick = async () => {
    if (!await uiConfirm('重置该节点的流量统计与配额计数？', { title: '重置流量' })) return;
    try {
      await api(`api/nodes/${node.id}/reset`, { method: 'POST' });
      toast('已重置');
      refreshAll();
      openDetail(node);
    } catch (e) { toast(e.message, 'err'); }
  };

  const body = $('#detailBody');
  const loadStats = async (range) => {
    range = range || '7d';
    const r = await api(`api/nodes/${node.id}/stats?range=${range}`).catch(e => { toast(e.message, 'err'); return null; });
    if (!r) return;
    const live = r.live || {};
    const used = live.quotaUsed || 0;
    const quotaHtml = node.quota && node.quota.enabled && node.quota.bytes
      ? `<div class="meter"><i style="width:${Math.min(100, used / node.quota.bytes * 100)}%"></i></div>
         <div class="hint">已用 ${fmtBytes(used)} / ${fmtBytes(node.quota.bytes)}
         · ${live.quotaUntil ? '周期结束 ' + fmtTime(live.quotaUntil) : '不重置'}
         ${live.quotaBlocked ? ' · <span class="error-text">已超限暂停</span>' : ''}</div>`
      : '<span class="tertiary">未启用流量配额</span>';
    body.innerHTML = `
      <div class="kv" style="margin-bottom:22px">
        <div class="k">状态</div><div class="v">${statusTag(node.enabled, live.quotaBlocked) || '<span class="status-inline"><span class="status-dot ok"></span>运行中</span>'}</div>
        <div class="k">落地机</div><div class="v mono">${node.mode === 'reality' ? '本机 sing-box（REALITY）' : (node.mode === 'gost' && node.gostLocal ? '本机直出' : `${esc(node.targetHost)}:${node.targetPort}`)} · ${esc(node.protocol)}</div>
        <div class="k">监听端口</div><div class="v mono">${node.listenPort}${node.udp ? ' · 附加 UDP' : ''}</div>
        <div class="k">连接数</div><div class="v">当前 ${live.currentConns || 0} · 累计 ${live.totalConns || 0}</div>
        <div class="k">今日流量</div><div class="v mono">↑ ${fmtBytes(node.todayIn)} / ↓ ${fmtBytes(node.todayOut)}</div>
        <div class="k">本月流量</div><div class="v mono">↑ ${fmtBytes(node.monthIn)} / ↓ ${fmtBytes(node.monthOut)}</div>
        <div class="k">累计流量</div><div class="v mono">↑ ${fmtBytes(node.totalIn)} / ↓ ${fmtBytes(node.totalOut)}</div>
        <div class="k">流量配额</div><div class="v">${quotaHtml}</div>
      </div>
      <div class="card-head">
        <div><h2 style="font-size:15px">流量曲线</h2><div class="desc">悬停查看每一天的上行与下行</div></div>
        <div class="tabs" id="detailTabs">
          <button type="button" data-range="24h" class="${range === '24h' ? 'active' : ''}">24 小时</button>
          <button type="button" data-range="7d" class="${range === '7d' ? 'active' : ''}">7 天</button>
          <button type="button" data-range="30d" class="${range === '30d' ? 'active' : ''}">30 天</button>
        </div>
      </div>
      <div class="chart-wrap">
        <canvas id="detailChart" class="chart-box" style="width:100%" role="img" aria-label="节点流量曲线"></canvas>
      </div>
      ${node.mode === 'gost' ? '<div id="detailDeploy"></div>' : ''}`;
    const pts = r.points || [];
    const cv = $('#detailChart');
    if (!pts.length) {
      cv.replaceWith(Object.assign(document.createElement('div'), { className: 'chart-empty', innerHTML: '<span data-icon="activity"></span><p>该时间范围内暂无流量数据</p>' }));
      renderIcons(body);
    } else if (window.Advanced && Advanced.chart) {
      Advanced.chart.line(cv, {
        labels: pts.map(p => range === '24h' ? fmtHour(p.ts) : fmtDay(p.ts)),
        series: [
          { name: '上行', data: pts.map(p => p.in || 0) },
          { name: '下行', data: pts.map(p => p.out || 0) },
        ],
        format: v => fmtBytes(v),
        yFormat: v => fmtBytes(v),
        padding: { l: 68, r: 16, t: 14, b: 26 },
        duration: 800,
      });
    }
    $$('#detailBody .tabs button').forEach(b => {
      b.onclick = () => { $$('#detailBody .tabs button').forEach(x => x.classList.toggle('active', x === b)); loadStats(b.dataset.range); };
    });
    if (node.mode === 'gost') renderDeploy(node, '#detailDeploy');
  };
  loadStats('7d');
}

/* ---------------- 按节点订阅 ---------------- */
// openNodeSub 拉取该节点专属订阅信息：选项卡切换客户端连接 / 通用订阅 / Clash Meta
async function openNodeSub(node) {
  openModal(`
    <button class="modal-close" type="button">×</button>
    <h2>订阅 · ${esc(node.name)}</h2>
    <div id="subBody"><div class="loading">加载中…</div></div>
  `, true);
  const body = $('#subBody');
  const [r, linkR] = await Promise.all([
    api(`api/nodes/${node.id}/subscription`).catch(e => { toast(e.message, 'err'); return null; }),
    api(`api/nodes/${node.id}/link`).catch(() => null),
  ]);
  if (!r) { body.innerHTML = '<div class="notice warn">无法生成订阅链接。</div>'; return; }
  const t = Date.now();
  const qr = u => `${BASE}api/qrcode?text=${encodeURIComponent(u)}&t=${t}`;
  const schemeNote = r.scheme === 'https'
    ? '已通过 <b>HTTPS</b> 提供（证书就绪）。'
    : '当前为 <b>HTTP</b>。如需 HTTPS，请到「订阅与证书」配置域名并申请证书。';
  const items = [];
  items.push({
    id: 'client',
    label: '客户端连接',
    hint: `节点连接地址 <span class="mono">${esc(state.publicHost)}:${node.listenPort}</span>`,
    url: (linkR && linkR.url) || '',
    qr: `${BASE}api/nodes/${node.id}/qrcode?t=${t}`,
    copyLabel: '复制连接地址',
    empty: '（无法生成：请在系统设置中填写服务器地址）',
    notice: r.enabled ? '' : '该节点已停用，订阅内容为空。',
  });
  items.push({
    id: 'universal',
    label: '通用订阅',
    hint: '自动识别 Clash / v2rayN 的通用订阅链接',
    url: r.url,
    qr: qr(r.url),
    copyLabel: '复制订阅链接',
    notice: r.enabled ? '' : '该节点已停用，订阅内容为空。',
  });
  if (r.clashSupported) {
    items.push({
      id: 'clash',
      label: 'Clash Meta',
      hint: 'Clash Meta / mihomo（强制 YAML）',
      url: r.clashURL,
      qr: qr(r.clashURL),
      copyLabel: '复制 Clash 链接',
    });
  }
  const tabs = items.map((it, i) => `<button type="button" role="tab" class="${i === 0 ? 'active' : ''}" aria-selected="${i === 0 ? 'true' : 'false'}" data-sub-tab="${it.id}">${it.label}</button>`).join('');
  const panels = items.map((it, i) => `
    <section class="sub-panel" role="tabpanel" data-sub-panel="${it.id}"${i === 0 ? '' : ' hidden'}>
      <div class="sub-panel-head">
        <div class="sub-hint">${it.hint}</div>
        ${it.notice ? `<div class="notice warn">${esc(it.notice)}</div>` : ''}
      </div>
      <div class="sub-qr-wrap">
        <div class="sub-qr-box"><img src="${it.qr}" alt="${it.label}二维码"></div>
        <div class="sub-url">
          <div class="code-box">${it.url ? esc(it.url) : it.empty}</div>
          <div class="btn-group">
            ${it.url ? `<button class="btn glow-btn sm" type="button" data-copy="${esc(it.url)}"><span data-icon="copy"></span>${it.copyLabel}</button>` : ''}
          </div>
        </div>
      </div>
    </section>`).join('');
  const clashNote = r.clashSupported ? '' : '<div class="notice">当前协议或通道需要 GOST 客户端。通用订阅中已包含可传给 <span class="mono">gost -F</span> 的节点地址。</div>';
  body.innerHTML = `
    <div class="notice sub-scheme">${r.enabled ? '' : '<b>该节点已停用，订阅内容为空。</b> '}${schemeNote}</div>
    <div class="tabs raised sub-tabs" id="subTabs" role="tablist">${tabs}</div>
    <div class="sub-panels">${panels}</div>
    ${clashNote}
    <div class="section-label">通用直链（v2rayN / Shadowrocket）</div>
    <div class="sub-universal">
      <div class="code-box">${esc(r.universalURL)}</div>
      <button class="btn secondary sm" type="button" data-copy="${esc(r.universalURL)}"><span data-icon="copy"></span>复制直链</button>
    </div>
    <div class="modal-actions">
      <button class="btn secondary" id="subResetToken" type="button">重置令牌</button>
    </div>`;
  UI.bindAll(body);
  const tabsEl = $('#subTabs');
  if (tabsEl) {
    bindTabsFluid(tabsEl);
    tabsEl.addEventListener('click', e => {
      const b = e.target.closest('[data-sub-tab]');
      if (!b) return;
      $$('#subTabs button').forEach(x => {
        const on = x === b;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $$('#subBody .sub-panel').forEach(p => { p.hidden = p.dataset.subPanel !== b.dataset.subTab; });
      positionTabsFluid(tabsEl, true);
    });
  }
  $$('#subBody [data-copy]').forEach(b => b.onclick = () => copyText(b.dataset.copy));
  $('#subResetToken').onclick = async () => {
    if (!await uiConfirm('重置该节点订阅令牌？旧的订阅链接与二维码将立即失效。', { title: '重置令牌' })) return;
    try {
      await api(`api/nodes/${node.id}/subscription/reset`, { method: 'POST' });
      toast('已重置订阅令牌');
      openNodeSub(node);
    } catch (e) { toast(e.message, 'err'); }
  };
}

/* ---------------- 通知设置 ---------------- */
async function loadNotify(force) {
  if (state.notify && !force) { renderNotify(); return; }
  try {
    state.notify = await api('api/notify');
    renderNotify();
  } catch (e) { toast(e.message, 'err'); }
}

function renderNotify() {
  const n = state.notify;
  if (!n) return;
  $('#tgEnabled').checked = !!n.enabled;
  $('#tgToken').value = '';
  $('#tgToken').placeholder = n.hasToken ? `已保存（${n.token}），留空不修改` : '123456:ABC-DEF...';
  $('#tgChat').value = n.chatId || '';
  $('#tgApiBase').value = n.apiBase || 'https://api.telegram.org';
  $('#tgCooldown').value = n.cooldown || 600;
  $('#thTraffic').value = (n.trafficThresholds || []).join(',');
  $('#thCPU').value = n.cpu;
  $('#thMem').value = n.mem;
  $('#thDisk').value = n.disk;

  const names = n.allEvents || {};
  const ev = n.events || {};
  $('#tgEvents').innerHTML = Object.keys(names).map(k => `
    <div class="event-item"><label class="switch sm"><input type="checkbox" data-event="${k}" ${ev[k] !== false ? 'checked' : ''}><span class="track"></span>
      <span><span class="txt">${esc(names[k])}</span></span></label></div>`).join('');
}

$('#tgSaveBtn').onclick = async () => {
  const events = {};
  $$('#tgEvents input[data-event]').forEach(i => { events[i.dataset.event] = i.checked; });
  const thresholds = $('#thTraffic').value.split(',').map(s => parseInt(s.trim(), 10)).filter(v => v > 0 && v < 100);
  const body = {
    enabled: $('#tgEnabled').checked,
    chatId: $('#tgChat').value.trim(),
    apiBase: $('#tgApiBase').value.trim(),
    cooldown: parseInt($('#tgCooldown').value || '600', 10),
    events,
    trafficThresholds: thresholds.length ? thresholds : [80, 95],
    cpu: parseFloat($('#thCPU').value || '0'),
    mem: parseFloat($('#thMem').value || '0'),
    disk: parseFloat($('#thDisk').value || '0'),
  };
  const token = $('#tgToken').value.trim();
  if (token) body.token = token;
  try {
    await api('api/notify', { method: 'PUT', body });
    toast('通知设置已保存');
    state.notify = null;
    await loadNotify(true);
  } catch (e) { toast(e.message, 'err'); }
};

$('#tgTestBtn').onclick = async () => {
  const btn = $('#tgTestBtn');
  btn.disabled = true;
  try {
    // 先保存再测试，避免"填了没保存"的困惑
    await $('#tgSaveBtn').onclick();
    await api('api/notify/test', { method: 'POST' });
    toast('测试通知已发送，请查看 Telegram');
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; }
};

/* ---------------- 系统设置 ---------------- */
async function loadSystem() {
  try {
    const [sys, st, sc] = await Promise.all([
      api('api/system'), api('api/settings'),
      api('api/sub-config').catch(() => null),
    ]);
    state.system = sys;
    state.settings = st;
    state.subConfig = sc;
    renderSystem();
    refresh2FAState();
  } catch (e) { toast(e.message, 'err'); }
}

function renderSystem() {
  const sys = state.system, st = state.settings;
  if (!sys || !st) return;
  const p = sys.panel || {};
  const met = (sys.host && sys.host.metrics) || {};

  if (document.activeElement !== $('#sysListen')) {
    const port = String(p.listen || '').match(/:(\d+)$/)?.[1] || String(p.listen || '').match(/^\d+$/)?.[0] || '';
    $('#sysListen').value = port;
  }
  if (document.activeElement !== $('#sysBasePath')) $('#sysBasePath').value = p.basePath || '';
  if (document.activeElement !== $('#sysSiteTitle')) $('#sysSiteTitle').value = st.siteTitle || '';

  const host = location.host;
  const preview = `${p.basePath || ''}/`;
  $('#sysAccessInfo').innerHTML = `当前访问地址：<b>${esc(host + preview)}</b> · 进程启动于 ${fmtTime(p.startedAt)}（已运行 ${fmtDuration(p.uptime)}）`;

  if (document.activeElement !== $('#setHost')) $('#setHost').value = st.configured || '';
  $('#setHost').placeholder = '自动探测（当前 ' + (sys.publicHost || '未知') + '）';
  if (document.activeElement !== $('#setSample')) $('#setSample').value = st.sampleSeconds;
  if (document.activeElement !== $('#setRetention')) $('#setRetention').value = st.retentionDays;
  if (document.activeElement !== $('#setLogLevel') && st.gostLogLevel) $('#setLogLevel').value = st.gostLogLevel;

  const g = sys.gost || {};
  const proc = g.process || {};
  $('#gostInfo').innerHTML = `
    <div class="k">状态</div><div class="v">${g.reachable === false ? '<span class="status-inline"><span class="status-dot bad"></span>API 不可达</span>' : (proc.running ? '<span class="status-inline"><span class="status-dot ok"></span>运行中</span>' : '<span class="status-inline"><span class="status-dot bad"></span>未运行</span>')}</div>
    <div class="k">PID</div><div class="v mono">${proc.pid || '—'}</div>
    <div class="k">重启次数</div><div class="v">${proc.restarts || 0}</div>
    <div class="k">最近退出</div><div class="v mono">${esc(proc.lastExit || '—')}</div>`;
  $('#gostPaths').textContent = `${g.bin || ''} · ${g.configFile || ''} · ${g.logFile || ''}`;

  if (p.version) state.version = p.version;
  applyBrand(state.siteTitle);

  renderSubConfig();
}

// renderSubConfig 渲染「订阅与证书」卡片。证书区只有一个：
// 直接显示当前生效证书（ACME 或手动）的证书/私钥内容；
// 修改（粘贴新内容）后点保存 → 转为手动证书；清空后保存 → 交回 ACME。
let certOrig = { cert: '', key: '' };
function renderSubConfig() {
  const sc = state.subConfig;
  if (!sc) return;
  const ae = document.activeElement;
  if (ae !== $('#subPort')) $('#subPort').value = sc.port || 8788;
  if (ae !== $('#subSuffix')) $('#subSuffix').value = sc.suffix || '/sub';
  if (ae !== $('#subDomain')) $('#subDomain').value = sc.domain || '';
  if (ae !== $('#subEmail')) $('#subEmail').value = sc.email || '';

  $('#subPreview').innerHTML = `订阅地址示例：<b class="mono">${esc(sc.sampleURL || '')}</b> · 当前协议 <b>${sc.tls ? 'HTTPS' : 'HTTP'}</b>`;

  const c = sc.cert || {};
  if (c.mode === 'manual' || c.mode === 'acme') {
    $('#certStatus').innerHTML = `证书状态：<b>${c.mode === 'manual' ? '手动证书' : 'ACME 自动证书'}</b>`
      + (c.domain ? ` · 域名 <b class="mono">${esc(c.domain)}</b>` : '')
      + (c.notAfter ? ` · 到期 ${fmtTime(c.notAfter)}` : '')
      + (c.issuer ? ` · 颁发者 ${esc(c.issuer)}` : '');
  } else {
    $('#certStatus').innerHTML = `证书状态：<b>未配置</b>（当前 HTTP）`
      + (c.err ? ` · ${esc(c.err)}` : ' · 填写订阅域名与 ACME 邮箱后点击「申请/续期证书」');
  }

  // 单证书区：回填当前生效内容；无证书则留空占位
  certOrig.cert = sc.certPEM || '';
  certOrig.key = sc.keyPEM || '';
  $('#subTlsCert').value = certOrig.cert;
  $('#subTlsKey').value = certOrig.key;
  const srcName = sc.certSource === 'manual' ? '手动上传' : sc.certSource === 'acme' ? 'ACME 自动签发' : '';
  $('#certAreaLabel').textContent = '证书（当前生效' + (srcName ? ` · ${srcName}` : '，未配置') + '）';
  $('#subTlsCert').placeholder = '-----BEGIN CERTIFICATE-----（粘贴内容并保存即改用手动证书）';
  $('#subTlsKey').placeholder = '-----BEGIN PRIVATE KEY-----';
  $('#manualCertHint').textContent = sc.certSource === 'manual'
    ? '当前使用手动证书（优先于 ACME）。修改后点「保存」生效；清空并保存则交回 ACME 自动证书。'
    : sc.certSource === 'acme'
      ? '上方为 ACME 自动签发的证书与私钥（只读参考）。想改用自有证书：把内容替换掉再保存即可；想恢复自动：清空两个框并保存。'
      : '尚未有生效证书。填写域名与邮箱后点「申请/续期证书」自动签发；或直接粘贴自有证书与私钥并保存。';
  $('#clearCertBtn').style.display = sc.certSource ? '' : 'none';
}

function copyCertField(id) {
  const t = $(id).value;
  if (!t) { toast('内容为空', 'err'); return; }
  navigator.clipboard.writeText(t).then(() => toast('已复制到剪贴板')).catch(() => {
    $(id).select(); document.execCommand('copy'); toast('已复制到剪贴板');
  });
}
$('#copyCertBtn').onclick = () => copyCertField('#subTlsCert');
$('#copyCertKeyBtn').onclick = () => copyCertField('#subTlsKey');

$('#sysSaveBtn').onclick = async () => {
  try {
    const r = await api('api/system', {
      method: 'PUT',
      body: { listen: $('#sysListen').value.trim(), basePath: $('#sysBasePath').value.trim() },
    });
    // 站点标题走 settings 接口，保存即热生效（无需重启，不提示重启）
    const title = ($('#sysSiteTitle') && $('#sysSiteTitle').value.trim()) || '';
    await api('api/settings', { method: 'PUT', body: { siteTitle: title } });
    applyBrand(title);
    if (!r.needRestart) { toast('已保存，站点标题即时生效'); }
    else { toast('已保存'); }
    state.system = null;
    await loadSystem();
    if (r.needRestart && await uiConfirm('监听地址或访问路径有变更，需要重启面板才能生效。是否立即重启？', { title: '需要重启', okText: '立即重启' })) {
      await api('api/system/restart', { method: 'POST' });
      waitReboot();
    }
  } catch (e) { toast(e.message, 'err'); }
};

$('#sysRestartBtn').onclick = async () => {
  if (!await uiConfirm('确定重启面板？当前页面会短暂断开。', { title: '重启面板' })) return;
  try {
    await api('api/system/restart', { method: 'POST' });
    waitReboot();
  } catch (e) { toast(e.message, 'err'); }
};

// 面板重启后轮询恢复
async function waitReboot() {
  toast('面板正在重启…');
  const next = location.pathname + location.hash;
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try {
      const res = await fetch(BASE + 'api/session', { credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) { toast('面板已重启'); location.href = next; return; }
      if (res.status === 401) { toast('面板已重启，请重新登录'); location.href = next; return; }
    } catch (e) { /* 等待中 */ }
  }
  const rb = document.getElementById('backupRestoreBtn'); if (rb) rb.disabled = false;
  toast('重启超时，请手动刷新页面', 'err');
}

$('#saveHostBtn').onclick = async () => {
  try {
    await api('api/settings', { method: 'PUT', body: { publicHost: $('#setHost').value.trim() } });
    toast('已保存');
    state.system = null;
    await refreshAll();
    await loadSystem();
  } catch (e) { toast(e.message, 'err'); }
};

$('#saveStatsBtn').onclick = async () => {
  try {
    const r = await api('api/settings', {
      method: 'PUT',
      body: { sampleSeconds: parseInt($('#setSample').value, 10), retentionDays: parseInt($('#setRetention').value, 10), gostLogLevel: $('#setLogLevel').value },
    });
    if (r.needGostRestart) {
      toast('已保存，正在重启 gost 生效…');
      try { await api('api/gost/restart', { method: 'POST' }); toast('gost 已重启'); }
      catch (e) { toast('设置已保存，但 gost 重启失败：' + e.message, 'err'); }
    } else {
      toast('已保存（采样间隔重启后生效）');
    }
    state.system = null;
    await loadSystem();
  } catch (e) { toast(e.message, 'err'); }
};

// 保存订阅与证书配置（热生效，无需重启面板）。
$('#saveSubBtn').onclick = async () => {
  const certPem = $('#subTlsCert').value.trim();
  const keyPem = $('#subTlsKey').value.trim();
  const edited = certPem !== certOrig.cert.trim() || keyPem !== certOrig.key.trim();
  if (edited && !!certPem !== !!keyPem) {
    toast('更换证书需证书与私钥同时填写（或同时清空）', 'err');
    return;
  }
  const body = {
    port: parseInt($('#subPort').value, 10),
    suffix: $('#subSuffix').value.trim(),
    domain: $('#subDomain').value.trim(),
    email: $('#subEmail').value.trim(),
  };
  // 仅当用户改动了证书区才提交 tls 字段：粘贴新内容=手动证书；清空=交回 ACME。
  if (edited) { body.tlsCert = certPem; body.tlsKey = keyPem; }
  const btn = $('#saveSubBtn');
  btn.disabled = true;
  try {
    await api('api/sub-config', { method: 'PUT', body });
    $('#subTlsCert').value = ''; $('#subTlsKey').value = '';
    state.subConfig = await api('api/sub-config');
    toast('已保存，订阅监听器已热更新');
    renderSubConfig();
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; }
};

// 清除手动证书，切回 ACME。
$('#clearCertBtn').onclick = async () => {
  if (!await uiConfirm('清空证书区并交回 ACME 自动证书？', { title: '清除手动证书' })) return;
  try {
    await api('api/sub-config', { method: 'PUT', body: { tlsCert: '', tlsKey: '' } });
    state.subConfig = await api('api/sub-config');
    toast('已清空，交回 ACME 自动证书');
    renderSubConfig();
  } catch (e) { toast(e.message, 'err'); }
};

// 申请/续期证书：先保存最新域名/邮箱，再触发 ACME 签发。
$('#issueCertBtn').onclick = async () => {
  const domain = $('#subDomain').value.trim();
  const email = $('#subEmail').value.trim();
  if (!domain || !email) { toast('请先填写订阅域名与 ACME 邮箱', 'err'); return; }
  const btn = $('#issueCertBtn');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = '申请中…（可能需数十秒）';
  try {
    await api('api/sub-config', { method: 'PUT', body: {
      port: parseInt($('#subPort').value, 10),
      suffix: $('#subSuffix').value.trim(),
      domain, email,
    } });
    await api('api/cert/issue', { method: 'POST' });
    state.subConfig = await api('api/sub-config');
    toast('证书已签发/续期');
    renderSubConfig();
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = old; }
};

$('#gostRestartBtn').onclick = async () => {
  if (!await uiConfirm('重启 gost 会短暂中断所有转发连接，继续？', { title: '重启转发引擎', okText: '重启' })) return;
  const btn = $('#gostRestartBtn');
  btn.disabled = true;
  try {
    await api('api/gost/restart', { method: 'POST' });
    toast('gost 已重启');
    state.system = null;
    await refreshAll();
    await loadSystem();
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; }
};

$('#backupBtn').onclick = async () => {
  const btn = $('#backupBtn');
  btn.disabled = true;
  try {
    const res = await fetch(BASE + 'api/backup', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('备份失败：HTTP ' + res.status);
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename=([\w.\-]+)/);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = m ? m[1] : 'panel-backup.db';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('备份已下载');
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; }
};

// 选择备份文件（前端暂存，点击「导入恢复」才上传）
let restoreFile = null;
$('#backupFileBtn').onclick = () => $('#backupFileInput').click();
$('#backupFileInput').onchange = e => {
  const f = e.target.files && e.target.files[0];
  restoreFile = f || null;
  $('#backupRestoreBtn').disabled = !f;
  $('#backupFileInfo').textContent = f ? `已选择：${f.name}（${(f.size / 1024).toFixed(1)} KB）——点击「导入恢复」上传并自动重启面板` : '';
};
$('#backupRestoreBtn').onclick = async () => {
  if (!restoreFile) { toast('请先选择备份文件', 'err'); return; }
  if (!await uiConfirm(`确认用「${restoreFile.name}」覆盖当前面板数据？\n当前数据库会先另存为 panel.db.pre-restore，面板随后自动重启。`, { title: '导入恢复', okText: '恢复', danger: true })) return;
  const btn = $('#backupRestoreBtn');
  btn.disabled = true;
  try {
    const fd = new FormData();
    fd.append('file', restoreFile);
    const res = await fetch(BASE + 'api/backup/restore', { method: 'POST', credentials: 'same-origin', body: fd });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) || ('恢复失败 HTTP ' + res.status));
    toast('恢复成功，面板正在重启…');
    $('#backupFileInfo').textContent = '';
    restoreFile = null;
    waitReboot();
  } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
};

$('#gostLogsBtn').onclick = async () => {
  try {
    const r = await api('api/gost/logs?lines=300');
    openModal(`
      <button class="modal-close" type="button">×</button>
      <h2>gost 日志</h2>
      <pre class="logs">${esc((r.lines || []).join('\n')) || '（暂无日志）'}</pre>
      <div class="modal-actions"><button class="btn secondary" type="button" data-close>关闭</button></div>
    `, true);
  } catch (e) { toast(e.message, 'err'); }
};

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeAllDropdowns(); }
  if (e.key === 'Tab' && !dialogEl().classList.contains('hidden')) {
    const items = $$('button, input, select, textarea, a[href], [tabindex="0"]', dialogEl())
      .filter(el => !el.disabled && el.getClientRects().length);
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
});
/* ---------------- 启动 ---------------- */
init();
