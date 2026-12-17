/* ==========================================================================
   Atlas UI · 状态栏 Statusbar（独立行为）
   API:
     const sb = StatusBar.statusbar(el, { defaultMode, width, minWidth, maxWidth,
        draggable, resizable, persistKey, onModeChange, onExpand });
     sb.setMode('float' | 'bar' | 'mini') / sb.expand(bool) / sb.panel(bool) /
     sb.reset() / sb.getState() / sb.destroy()
     const orb = StatusBar.orb(el);
     orb.open() / orb.close() / orb.toggle() / orb.setBadge(n) / orb.notify()
     StatusBar.progress(el, percent)
     StatusBar.sound('open' | 'close' | 'tap'); StatusBar.setSound(bool)
   Advanced.statusbar / Advanced.orb 保留同名别名（文档兼容）。
   ========================================================================== */
'use strict';

var StatusBar = (function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function rootVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return parseFloat(v) || fallback;
  }

  /* ---------------- 合成点击音效（WebAudio，无外部文件） ---------------- */
  var soundOn = true;
  var audioCtx = null;
  function sound(kind) {
    if (!soundOn) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var t = audioCtx.currentTime;
      var o = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      if (kind === 'close') {
        o.type = 'sine';
        o.frequency.setValueAtTime(620, t);
        o.frequency.exponentialRampToValueAtTime(400, t + 0.075);
      } else if (kind === 'ping') {
        o.type = 'triangle';
        o.frequency.setValueAtTime(880, t);
        o.frequency.exponentialRampToValueAtTime(1320, t + 0.06);
      } else if (kind === 'tap') {
        o.type = 'triangle';
        o.frequency.setValueAtTime(760, t);
        o.frequency.exponentialRampToValueAtTime(640, t + 0.045);
      } else {
        o.type = 'sine';
        o.frequency.setValueAtTime(720, t);
        o.frequency.exponentialRampToValueAtTime(1180, t + 0.07);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.075, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + 0.18);
    } catch (e) { /* 无音频环境时静默 */ }
  }
  function setSound(on) { soundOn = !!on; }
  function isSoundOn() { return soundOn; }

  /* ---------------- 状态栏：float / bar / mini + 展开 ---------------- */
  var MODE_NAMES = { float: '悬浮伸缩', bar: '通栏自适应', mini: '折叠胶囊' };
  var toastPx = -1;
  function updateToastOffset() {
    var offset = 0;
    $$('.statusbar[data-mode]:not(.sb-inline)').forEach(function (el) {
      if (el.hidden) return;
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed') return;
      var r = el.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 64) offset = Math.max(offset, r.height + 22);
    });
    if (offset !== toastPx) {
      toastPx = offset;
      document.documentElement.style.setProperty('--sb-toast-offset', offset ? offset + 'px' : '0px');
    }
  }

  function statusbar(el, opts) {
    if (!el) return null;
    if (el._sbApi) return el._sbApi;
    opts = opts || {};
    var inline = el.hasAttribute('data-sb-inline') || opts.inline === true;
    var stage = inline ? null : (el.closest ? el.closest('.sb-stage') : null);
    var fixed = !inline && !stage && (el.classList.contains('sb-fixed') || el.hasAttribute('data-sb-fixed') || opts.fixed === true);
    if (fixed) el.classList.add('sb-fixed');
    var dock = !inline && (!!stage || fixed);
    var main = el.querySelector('.sb-main');
    if (!main) return null;

    var island = el.querySelector('.sb-island');
    var panel = el.querySelector('[data-sb-panel]');
    var panelBtn = el.querySelector('[data-sb-panel-toggle]');
    var grip = el.querySelector('.sb-grip');
    var resize = el.querySelector('.sb-resize');
    var modeBtns = $$('[data-sb-mode]', el);
    var persistKey = el.getAttribute('data-sb-persist') || opts.persistKey || null;
    if (persistKey === 'false' || persistKey === 'off') persistKey = null;
    var minW = Number(el.getAttribute('data-sb-min')) || opts.minWidth || rootVar('--sb-w-min', 360);
    var maxW = Number(el.getAttribute('data-sb-max')) || opts.maxWidth || rootVar('--sb-w-max', 720);
    var edge = rootVar('--sb-edge', 8);
    var state = { mode: el.getAttribute('data-mode') || 'float', width: null, pos: null, customPos: false, expanded: false, panel: false };
    var liveCleanup = null;
    var docListeners = [];
    var timers = [];

    function bounds() {
      if (stage) return { left: 0, top: 0, width: stage.clientWidth, height: stage.clientHeight };
      return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    }
    function widthBounds() {
      var w = stage ? stage.clientWidth : window.innerWidth;
      var mx = Math.min(maxW, w - 24);
      var mn = Math.min(minW, mx);
      return { min: mn, max: mx };
    }
    function rectLocal() {
      var r = el.getBoundingClientRect();
      if (stage) {
        var sr = stage.getBoundingClientRect();
        return { left: r.left - sr.left, top: r.top - sr.top, width: r.width, height: r.height };
      }
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    function saveStore() {
      if (!persistKey) return;
      try { localStorage.setItem(persistKey, JSON.stringify({ mode: state.mode, width: state.width, pos: state.pos })); } catch (e) {}
    }
    function readStore() {
      if (!persistKey) return;
      try {
        var d = JSON.parse(localStorage.getItem(persistKey) || 'null');
        if (!d || typeof d !== 'object') return;
        if (MODE_NAMES[d.mode]) state.mode = d.mode;
        if (typeof d.width === 'number' && isFinite(d.width) && d.width > 0) state.width = d.width;
        if (d.pos && isFinite(d.pos.x) && isFinite(d.pos.y)) { state.pos = { x: d.pos.x, y: d.pos.y }; state.customPos = true; }
      } catch (e) {}
    }
    function reclamp() {
      if (!dock || state.mode === 'bar') return;
      var b = bounds(), r = rectLocal();
      var nx = clamp(r.left, edge, Math.max(edge, b.width - r.width - edge));
      var ny = clamp(r.top, edge, Math.max(edge, b.height - r.height - edge));
      if (Math.abs(nx - r.left) > 0.5 || Math.abs(ny - r.top) > 0.5) {
        el.style.left = nx + 'px'; el.style.top = ny + 'px';
        el.style.right = 'auto'; el.style.bottom = 'auto';
        if (state.pos) { state.pos = { x: nx, y: ny }; saveStore(); }
      }
    }
    function applyLayout() {
      el.setAttribute('data-mode', state.mode);
      modeBtns.forEach(function (b) {
        b.setAttribute('aria-checked', b.getAttribute('data-sb-mode') === state.mode ? 'true' : 'false');
      });
      if (!dock) { updateToastOffset(); return; }
      if (state.mode === 'bar') {
        el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = ''; el.style.width = '';
      } else {
        if (state.mode === 'float') {
          if (state.width) {
            var wb = widthBounds();
            el.style.width = Math.round(clamp(state.width, wb.min, wb.max)) + 'px';
          } else {
            el.style.width = '';
          }
        } else {
          el.style.width = '';
        }
        if (state.pos) {
          el.style.left = state.pos.x + 'px'; el.style.top = state.pos.y + 'px';
          el.style.right = 'auto'; el.style.bottom = 'auto';
          var t = setTimeout(reclamp, 0);
          timers.push(t);
        } else {
          el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = '';
        }
      }
      updateToastOffset();
    }
    function setWidthValue(w, save) {
      var wb = widthBounds();
      var nw = Math.round(clamp(w, wb.min, wb.max));
      el.style.width = nw + 'px';
      state.width = nw;
      if (save) saveStore();
    }
    function setIsland(open, silent) {
      if (!island) return;
      open = !!open && state.mode !== 'mini';
      island.classList.toggle('open', open);
      island.setAttribute('aria-expanded', open ? 'true' : 'false');
      el.classList.toggle('sb-metrics-open', open);
      state.expanded = open;
      if (open) {
        var t = setTimeout(reclamp, 560);
        timers.push(t);
      }
      if (!silent) sound('tap');
      if (typeof opts.onExpand === 'function') opts.onExpand(open);
    }
    function setPanel(open) {
      if (!panel) return;
      open = !!open;
      if (open === state.panel) return;
      state.panel = open;
      if (open) {
        setIsland(false, true);
        panel.hidden = false;
        void panel.offsetWidth;
        requestAnimationFrame(function () { el.classList.add('sb-panel-open'); });
        if (panelBtn) panelBtn.setAttribute('aria-expanded', 'true');
      } else {
        el.classList.remove('sb-panel-open');
        if (panelBtn) panelBtn.setAttribute('aria-expanded', 'false');
        var t = setTimeout(function () { if (!state.panel) panel.hidden = true; }, 260);
        timers.push(t);
      }
      updateToastOffset();
    }
    function setMode(mode, silent) {
      if (!MODE_NAMES[mode]) mode = 'float';
      if (mode === state.mode) { applyLayout(); return; }
      setIsland(false, true);
      setPanel(false);
      state.mode = mode;
      applyLayout();
      saveStore();
      if (!silent) UI.toast('状态栏形态：' + MODE_NAMES[mode]);
      if (!silent) sound('tap');
      if (typeof opts.onModeChange === 'function') opts.onModeChange(mode);
    }
    function reset() {
      state.width = null; state.pos = null; state.customPos = false;
      state.mode = 'float';
      if (persistKey) { try { localStorage.removeItem(persistKey); } catch (e) {} }
      setIsland(false, true); setPanel(false);
      el.style.width = ''; el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = '';
      applyLayout();
      sound('tap');
    }

    /* 模式切换 */
    modeBtns.forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-sb-mode')); });
    });
    if (island) {
      island.addEventListener('click', function () {
        setPanel(false);
        setIsland(!island.classList.contains('open'));
      });
      island.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); island.click(); }
      });
    }
    if (panelBtn) panelBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      setPanel(!state.panel);
      sound('tap');
    });
    el.addEventListener('click', function (e) {
      if (state.mode !== 'mini') return;
      if (e.target.closest('button, a, input, select, textarea, .dropdown, .sb-panel')) return;
      setMode('float');
    });

    /* 拖动：float / mini */
    function dragBlocked(e) {
      if (!dock || !grip || opts.draggable === false) return true;
      if (e.button !== undefined && e.button !== 0) return true;
      if (state.mode === 'bar') return true;
      return false;
    }
    var dragActive = false;
    function startDrag(e) {
      if (dragBlocked(e)) return;
      e.preventDefault();
      var b = bounds(), r = rectLocal();
      var startX = e.clientX, startY = e.clientY, sl = r.left, st = r.top;
      var pid = e.pointerId;
      dragActive = true;
      el.classList.add('sb-dragging');
      el.style.left = r.left + 'px'; el.style.top = r.top + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto';
      try { if (grip.setPointerCapture && pid !== undefined) grip.setPointerCapture(pid); } catch (err) {}
      var nx = r.left, ny = r.top, raf = null;
      function move(ev) {
        nx = clamp(sl + ev.clientX - startX, edge, Math.max(edge, b.width - r.width - edge));
        ny = clamp(st + ev.clientY - startY, edge, Math.max(edge, b.height - r.height - edge));
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = null;
          el.style.left = nx + 'px'; el.style.top = ny + 'px';
        });
      }
      function up() {
        if (!dragActive) return;
        dragActive = false;
        el.classList.remove('sb-dragging');
        try { if (grip.releasePointerCapture && pid !== undefined) grip.releasePointerCapture(pid); } catch (err) {}
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        state.pos = { x: nx, y: ny }; state.customPos = true;
        saveStore();
        applyLayout();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', up);
    }
    if (grip) {
      grip.addEventListener('pointerdown', startDrag);
      grip.addEventListener('dblclick', function (e) { e.preventDefault(); reset(); });
      grip.addEventListener('keydown', function (e) {
        var dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        if (e.key === 'Home') { e.preventDefault(); reset(); return; }
        var d = dirs[e.key];
        if (!d || !dock || state.mode === 'bar') return;
        e.preventDefault();
        var step = e.shiftKey ? 24 : 8;
        var r = rectLocal(), b = bounds();
        var nx = clamp(r.left + d[0] * step, edge, Math.max(edge, b.width - r.width - edge));
        var ny = clamp(r.top + d[1] * step, edge, Math.max(edge, b.height - r.height - edge));
        el.style.left = nx + 'px'; el.style.top = ny + 'px';
        el.style.right = 'auto'; el.style.bottom = 'auto';
        state.pos = { x: nx, y: ny }; state.customPos = true;
        saveStore();
      });
    }

    /* 调宽：float */
    var resizeActive = false;
    function startResize(e) {
      if (!dock || !resize || opts.resizable === false || state.mode !== 'float') return;
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      if (state.expanded) setIsland(false, true);
      var startX = e.clientX, startW = rectLocal().width, pid = e.pointerId;
      resizeActive = true;
      el.classList.add('sb-dragging');
      try { if (resize.setPointerCapture && pid !== undefined) resize.setPointerCapture(pid); } catch (err) {}
      function move(ev) {
        if (!resizeActive) return;
        setWidthValue(startW + ev.clientX - startX, false);
      }
      function up() {
        if (!resizeActive) return;
        resizeActive = false;
        el.classList.remove('sb-dragging');
        try { if (resize.releasePointerCapture && pid !== undefined) resize.releasePointerCapture(pid); } catch (err) {}
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        saveStore();
        reclamp();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', up);
    }
    if (resize) {
      resize.addEventListener('pointerdown', startResize);
      resize.addEventListener('keydown', function (e) {
        if (!dock || state.mode !== 'float') return;
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        var step = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 48 : 16);
        var baseW = state.width || rectLocal().width;
        setWidthValue(baseW + step, true);
      });
    }

    /* 点击外部 / Esc */
    function onDocDown(e) {
      if (state.panel && !el.contains(e.target)) setPanel(false);
    }
    function onDocKey(e) {
      if (e.key !== 'Escape') return;
      if (!state.panel && !state.expanded) return;
      if (document.querySelector('.modal, .drawer, .dropdown-menu.open, .popover')) return;
      if (state.panel) setPanel(false);
      if (state.expanded) setIsland(false, true);
    }
    function onWinResize() {
      if (!dock) return;
      if (state.mode === 'float' && state.width) {
        var wb = widthBounds();
        if (state.width > wb.max || state.width < wb.min) setWidthValue(state.width, false);
      }
      reclamp();
      updateToastOffset();
    }
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onDocKey);
    window.addEventListener('resize', onWinResize);
    docListeners.push(['pointerdown', onDocDown, true], ['keydown', onDocKey, false]);

    /* 时钟 / 实时指标（data-sb-live 才接入演示数据） */
    var clock = el.querySelector('[data-sb-clock]');
    var clockTimer = null;
    if (clock) {
      var tick = function () {
        var d = new Date();
        var p = function (n) { return String(n).padStart(2, '0'); };
        clock.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
      };
      tick();
      clockTimer = setInterval(tick, 1000);
    }
    if (el.hasAttribute('data-sb-live')) {
      var bars = $$('[data-sb-bar]', el);
      var vals = $$('[data-sb-val]', el);
      var base = bars.map(function (b, i) {
        var w = parseFloat(b.style.width);
        return isFinite(w) ? w : (i === 0 ? 34 : 62);
      });
      var cur = base.slice();
      var spark = el.querySelector('[data-sb-spark]');
      var sparkApi = null, sparkData = [];
      for (var i = 0; i < 14; i++) sparkData.push(40 + Math.sin(i * 0.7) * 10 + Math.random() * 12);
      if (spark && window.Advanced && Advanced.chart && Advanced.chart.spark) {
        try { sparkApi = Advanced.chart.spark(spark, { data: sparkData, animate: true }); } catch (e) {}
      }
      var metricTimer = setInterval(function () {
        cur = cur.map(function (v, idx) {
          var b0 = base[idx];
          return clamp(v + (Math.random() * 10 - 5), Math.max(5, b0 - 14), Math.min(98, b0 + 16));
        });
        bars.forEach(function (b, idx) {
          var v = Math.round(cur[idx]);
          b.style.width = v + '%';
          if (vals[idx]) vals[idx].textContent = v + '%';
        });
        if (sparkApi) {
          sparkData.shift();
          sparkData.push(clamp(sparkData[sparkData.length - 1] + (Math.random() * 18 - 9), 15, 90));
          try { sparkApi.setData(sparkData, true); } catch (e) {}
        }
      }, 2200);
      liveCleanup = function () { clearInterval(metricTimer); };
    }

    /* 初始状态 */
    readStore();
    if (!MODE_NAMES[state.mode]) state.mode = 'float';
    applyLayout();
    updateToastOffset();

    var api = {
      el: el,
      setMode: setMode,
      expand: function (open) { setIsland(open !== false); },
      panel: function (open) { setPanel(open); },
      reset: reset,
      getState: function () { return { mode: state.mode, width: state.width, pos: state.pos, customPos: state.customPos, expanded: state.expanded, panel: state.panel }; },
      destroy: function () {
        if (clockTimer) clearInterval(clockTimer);
        if (liveCleanup) liveCleanup();
        timers.forEach(clearTimeout);
        docListeners.forEach(function (d) { document.removeEventListener(d[0], d[1], d[2]); });
        window.removeEventListener('resize', onWinResize);
        el._sbApi = null;
        updateToastOffset();
      }
    };
    el._sbApi = api;
    return api;
  }

  /* ---------------- 圆形气泡 + 气泡消息框 ---------------- */
  function orb(el, opts) {
    if (!el) return null;
    if (el._sbOrb) return el._sbOrb;
    opts = opts || {};
    var btn = el.querySelector('.sb-orb-btn');
    var box = el.querySelector('[data-sb-msgbox]');
    var badge = el.querySelector('[data-sb-orb-badge]');
    var unreadEl = el.querySelector('[data-sb-msg-unread]');
    var closeBtn = el.querySelector('[data-sb-msg-close]');
    var open = false;
    var unread = badge ? (parseInt(String(badge.textContent).replace(/\D/g, ''), 10) || 0) : 0;
    var closeTimer = null, popTimer = null, ringTimer = null;

    function updateBadge() {
      if (badge) {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.hidden = unread <= 0;
      }
      if (unreadEl) unreadEl.textContent = unread > 0 ? unread + ' 条未读' : '已读';
      if (btn) btn.setAttribute('aria-label', '打开消息' + (unread > 0 ? '，' + unread + ' 条未读' : ''));
    }
    function pop() {
      el.classList.remove('is-popping');
      void el.offsetWidth;
      el.classList.add('is-popping');
      clearTimeout(popTimer);
      popTimer = setTimeout(function () { el.classList.remove('is-popping'); }, 460);
    }
    function setOpen(v) {
      v = !!v;
      if (v === open) return;
      open = v;
      clearTimeout(closeTimer);
      if (v) {
        if (box) { box.hidden = false; void box.offsetWidth; }
        requestAnimationFrame(function () { el.classList.toggle('is-open', open); });
        if (unread) { unread = 0; updateBadge(); }
      } else {
        el.classList.remove('is-open');
        if (box) {
          closeTimer = setTimeout(function () { if (!open) box.hidden = true; }, 220);
        }
      }
      if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      sound(open ? 'open' : 'close');
      pop();
    }
    function onDocDown(e) {
      if (open && !el.contains(e.target)) setOpen(false);
    }
    function onDocKey(e) {
      if (e.key !== 'Escape' || !open) return;
      if (document.querySelector('.modal, .drawer, .dropdown-menu.open, .popover')) return;
      setOpen(false);
    }
    if (btn) btn.addEventListener('click', function (e) { e.stopPropagation(); setOpen(!open); });
    if (closeBtn) closeBtn.addEventListener('click', function () { setOpen(false); });
    if (box) box.addEventListener('click', function (e) { if (e.target.closest('[data-sb-msg-close]')) setOpen(false); });
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onDocKey);
    updateBadge();

    var api = {
      el: el,
      open: function () { setOpen(true); },
      close: function () { setOpen(false); },
      toggle: function () { setOpen(!open); },
      setBadge: function (n) { unread = Math.max(0, Math.round(Number(n) || 0)); updateBadge(); },
      notify: function () {
        unread += 1;
        updateBadge();
        el.classList.remove('is-ringing');
        void el.offsetWidth;
        el.classList.add('is-ringing');
        clearTimeout(ringTimer);
        ringTimer = setTimeout(function () { el.classList.remove('is-ringing'); }, 1050);
        if (soundOn) sound('ping');
      },
      getState: function () { return { open: open, unread: unread }; },
      destroy: function () {
        clearTimeout(closeTimer); clearTimeout(popTimer); clearTimeout(ringTimer);
        document.removeEventListener('pointerdown', onDocDown, true);
        document.removeEventListener('keydown', onDocKey);
        el._sbOrb = null;
      }
    };
    el._sbOrb = api;
    return api;
  }

  /* ---------------- 进度条 API ---------------- */
  function progress(el, pct) {
    if (!el) return;
    var v = clamp(Number(pct) || 0, 0, 100);
    el.setAttribute('aria-valuenow', String(Math.round(v)));
    var fill = el.querySelector('i') || el;
    fill.style.setProperty('--p', v + '%');
  }

  function init(root) {
    root = root || document;
    $$('.statusbar[data-statusbar]', root).forEach(function (el) { statusbar(el); });
    $$('[data-sb-orb]', root).forEach(function (el) { orb(el); });
    updateToastOffset();
  }
  function get(el) { return el && (el._sbApi || el._sbOrb) || null; }

  window.addEventListener('resize', function () { updateToastOffset(); });
  return {
    init: init,
    statusbar: statusbar,
    orb: orb,
    progress: progress,
    get: get,
    sound: sound,
    setSound: setSound,
    isSoundOn: isSoundOn,
    updateToastOffset: updateToastOffset
  };
})();

if (window.Advanced) {
  Advanced.statusbar = StatusBar.statusbar;
  Advanced.orb = StatusBar.orb;
}
