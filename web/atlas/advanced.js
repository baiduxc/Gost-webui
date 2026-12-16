/* ==========================================================================
   Atlas UI · 进阶组件行为（v2）
   Advanced.chart.{line,bars,donut,spark}
   Advanced.popover(trigger, {html, width, className, onMount})
   Advanced.window({stage, title, w, h, x, y, html, ...})
   Advanced.console(el, {title, prompt, generator, onCommand})
   Advanced.statusbar(el)
   依赖：icons.js（可选，图标已由 UI.mountIcons 渲染）
   ========================================================================== */
'use strict';

var Advanced = (function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeOutBack(t) {
    var c1 = 1.4, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  function raf(ms, onFrame, onDone) {
    var start = null;
    function step(ts) {
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / ms);
      onFrame(t);
      if (t < 1) requestAnimationFrame(step);
      else if (onDone) onDone();
    }
    requestAnimationFrame(step);
  }

  /* ==================================================================
     图表
     ================================================================== */
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var chart = (function () {
    function setup(canvas) {
      var dpr = window.devicePixelRatio || 1;
      var w = canvas.clientWidth || 320;
      var h = canvas.clientHeight || 200;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return { ctx: ctx, w: w, h: h };
    }
    function niceMax(max, ticks) {
      ticks = ticks || 4;
      var raw = Math.max(1, max) / ticks;
      var pow = Math.pow(10, Math.floor(Math.log10(raw)));
      var n = raw / pow;
      var step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
      return step * ticks;
    }
    function smoothPath(ctx, pts) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 0; i < pts.length - 1; i++) {
        var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        ctx.bezierCurveTo(
          p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
          p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
          p2[0], p2[1]);
      }
    }
    function ensureWrap(canvas) {
      var wrap = canvas.parentNode;
      if (!wrap.classList.contains('chart-wrap')) {
        var w = document.createElement('div');
        w.className = 'chart-wrap';
        wrap.insertBefore(w, canvas);
        w.appendChild(canvas);
        wrap = w;
      }
      return wrap;
    }
    function ensureTip(wrap) {
      var tip = wrap.querySelector('.chart-tip');
      if (!tip) {
        tip = document.createElement('div');
        tip.className = 'chart-tip';
        wrap.appendChild(tip);
      }
      return tip;
    }
    function themeWatch(fn) {
      if (!window.MutationObserver) return;
      new MutationObserver(fn).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    /* ---------------- 折线 ---------------- */
    function line(canvas, opts) {
      opts = opts || {};
      var labels = opts.labels || [];
      var series = opts.series || [];
      var pad = { l: 44, r: 16, t: 14, b: 26 };
      if (opts.padding) pad = Object.assign({}, pad, opts.padding);
      var wrap = ensureWrap(canvas);
      var tip = ensureTip(wrap);
      var state = { progress: 0, hover: null };
      var done = false;
      var rafId = 0;

      function colors() {
        return {
          accent: css('--color-accent') || '#2e9e6b',
          gold: css('--color-gold') || '#9a7433',
          tertiary: css('--color-text-tertiary') || '#77777d',
          line: css('--color-border-light') || 'rgba(0,0,0,.07)',
          mono: css('--font-mono') || 'monospace',
          sans: css('--font-sans') || 'sans-serif'
        };
      }
      function draw(progress, hover) {
        progress = progress == null ? 1 : progress;
        var g = setup(canvas);
        var ctx = g.ctx, w = g.w, h = g.h;
        var c = colors();
        var cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
        var maxV = 0;
        series.forEach(function (s) { s.data.forEach(function (v) { if (v > maxV) maxV = v; }); });
        var nMax = niceMax(maxV, 4);
        function px(i) { return pad.l + (labels.length > 1 ? cw * i / (labels.length - 1) : cw / 2); }
        function py(v) { return pad.t + ch * (1 - (v || 0) / nMax); }

        // 网格 + Y 轴
        ctx.font = '10px ' + c.mono;
        ctx.textAlign = 'right';
        for (var i = 0; i <= 4; i++) {
          var y = pad.t + ch * i / 4;
          ctx.strokeStyle = c.line;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 5]);
          ctx.beginPath(); ctx.moveTo(pad.l, y + 0.5); ctx.lineTo(w - pad.r, y + 0.5); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = c.tertiary;
          var val = nMax * (4 - i) / 4;
          ctx.fillText(opts.yFormat ? opts.yFormat(val) : String(Math.round(val)), pad.l - 8, y + 4);
        }
        // X 轴
        if (labels.length) {
          ctx.textAlign = 'center';
          ctx.fillStyle = c.tertiary;
          var ticks = Math.min(6, labels.length);
          for (var t = 0; t < ticks; t++) {
            var idx = Math.round(t * (labels.length - 1) / Math.max(1, ticks - 1));
            if (labels.length === 2 && t === 1) idx = 1;
            ctx.fillText(labels[idx], px(idx), h - 8);
          }
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, pad.l + cw * progress + 2, h);
        ctx.clip();

        series.forEach(function (s, si) {
          var color = s.color || (si === 0 ? c.accent : c.gold);
          var pts = s.data.map(function (v, i) { return [px(i), py(v)]; });
          if (!pts.length) return;
          // 面积
          if (s.area !== false) {
            var grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch);
            grad.addColorStop(0, color + '38');
            grad.addColorStop(1, color + '00');
            ctx.beginPath();
            if (opts.smooth !== false) smoothPath(ctx, pts); else pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
            ctx.lineTo(px(pts.length - 1), pad.t + ch);
            ctx.lineTo(px(0), pad.t + ch);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
          }
          // 线
          ctx.beginPath();
          if (opts.smooth !== false) smoothPath(ctx, pts); else pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.shadowColor = color + '55';
          ctx.shadowBlur = 6;
          ctx.shadowOffsetY = 2;
          ctx.stroke();
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          // 末端点
          var last = pts[pts.length - 1];
          ctx.beginPath(); ctx.arc(last[0], last[1], 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
          ctx.beginPath(); ctx.arc(last[0], last[1], 6, 0, Math.PI * 2); ctx.fillStyle = color + '30'; ctx.fill();
        });
        ctx.restore();

        // hover
        if (hover != null && labels[hover] != null) {
          var hx = px(hover);
          ctx.strokeStyle = c.tertiary;
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 4]);
          ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, pad.t + ch); ctx.stroke();
          ctx.setLineDash([]);
          series.forEach(function (s, si) {
            var color = s.color || (si === 0 ? c.accent : c.gold);
            var hy = py(s.data[hover] || 0);
            ctx.beginPath(); ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = color; ctx.fill();
            ctx.lineWidth = 2; ctx.strokeStyle = css('--color-surface-strong') || '#fff'; ctx.stroke();
          });
        }
      }

      function showTip(hover) {
        if (hover == null || labels[hover] == null) { tip.classList.remove('show'); return; }
        var g = canvas.getBoundingClientRect();
        var w = g.width, h = g.height;
        var cw = w - pad.l - pad.r;
        var x = pad.l + (labels.length > 1 ? cw * hover / (labels.length - 1) : cw / 2);
        var g2 = colors();
        var rows = series.map(function (s, si) {
          var color = s.color || (si === 0 ? g2.accent : g2.gold);
          return '<div class="ct-row"><i style="background:' + color + '"></i>' + esc(s.name || '') +
            '<b>' + (opts.format ? opts.format(s.data[hover], s) : s.data[hover]) + '</b></div>';
        }).join('');
        tip.innerHTML = '<span class="ct-k">' + esc(labels[hover]) + '</span>' + rows;
        tip.style.left = clamp(x, 70, w - 70) + 'px';
        tip.style.top = '6px';
        tip.classList.add('show');
      }

      function frame(p) {
        state.progress = p;
        draw(p, state.hover);
        if (state.hover != null) showTip(state.hover);
      }
      function play() {
        cancelAnimationFrame(rafId);
        done = false;
        state.hover = null;
        tip.classList.remove('show');
        if (reduceMotion) { state.progress = 1; done = true; draw(1, null); return; }
        raf(opts.duration || 900, function (t) { frame(easeOutCubic(t)); }, function () {
          done = true;
          state.progress = 1;
          draw(1, null);
        });
      }
      function onMove(e) {
        if (!done) return;
        var r = canvas.getBoundingClientRect();
        var cw = r.width - pad.l - pad.r;
        var x = e.clientX - r.left - pad.l;
        var idx = labels.length > 1 ? Math.round(clamp(x / cw, 0, 1) * (labels.length - 1)) : 0;
        if (idx !== state.hover) {
          state.hover = idx;
          draw(1, idx);
          showTip(idx);
        }
      }
      function onLeave() {
        state.hover = null;
        tip.classList.remove('show');
        if (done) draw(1, null);
      }
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerleave', onLeave);
      if (window.ResizeObserver) new ResizeObserver(function () { draw(state.progress, state.hover); }).observe(canvas);
      themeWatch(function () { draw(state.progress, state.hover); });
      if (opts.animate === false || reduceMotion) { state.progress = 1; done = true; draw(1, null); }
      else play();
      return { el: canvas, replay: play, redraw: function () { draw(state.progress, state.hover); } };
    }

    /* ---------------- 柱状 ---------------- */
    function bars(canvas, opts) {
      opts = opts || {};
      var labels = opts.labels || [];
      var data = opts.data || [];
      var pad = { l: 40, r: 12, t: 14, b: 26 };
      if (opts.padding) pad = Object.assign({}, pad, opts.padding);
      var wrap = ensureWrap(canvas);
      var tip = ensureTip(wrap);
      var hover = null;
      var done = false;

      function draw(progress, hoverIdx) {
        var g = setup(canvas);
        var ctx = g.ctx, w = g.w, h = g.h;
        var accent = css('--color-accent') || '#2e9e6b';
        var tertiary = css('--color-text-tertiary') || '#77777d';
        var line = css('--color-border-light') || 'rgba(0,0,0,.07)';
        var mono = css('--font-mono') || 'monospace';
        var cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
        var maxV = Math.max.apply(null, data.concat([1]));
        var nMax = niceMax(maxV, 4);
        ctx.font = '10px ' + mono;
        ctx.textAlign = 'right';
        for (var i = 0; i <= 4; i++) {
          var y = pad.t + ch * i / 4;
          ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.setLineDash([3, 5]);
          ctx.beginPath(); ctx.moveTo(pad.l, y + 0.5); ctx.lineTo(w - pad.r, y + 0.5); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = tertiary;
          ctx.fillText(opts.yFormat ? opts.yFormat(nMax * (4 - i) / 4) : String(Math.round(nMax * (4 - i) / 4)), pad.l - 8, y + 4);
        }
        var n = data.length;
        var slot = cw / Math.max(1, n);
        var bw = Math.min(opts.maxBar || 30, slot * 0.52);
        var stagger = opts.stagger == null ? 55 : opts.stagger;
        data.forEach(function (v, i) {
          var local = clamp(progress * (1 + stagger * n / (opts.duration || 800)) - (i * stagger / (opts.duration || 800)), 0, 1);
          var e = easeOutBack(local);
          var bh = Math.max(0, ch * (v / nMax) * e);
          var x = pad.l + slot * i + (slot - bw) / 2;
          var yTop = pad.t + ch - bh;
          var active = hoverIdx === i;
          ctx.fillStyle = active ? (css('--color-gold') || '#9a7433') : (opts.color || accent);
          ctx.globalAlpha = progress >= 1 && hoverIdx != null && !active ? 0.45 : 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(x, yTop, bw, bh, [5, 5, 2, 2]);
          else ctx.rect(x, yTop, bw, bh);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = active ? (css('--color-text-primary') || '#1c1c1e') : tertiary;
          ctx.textAlign = 'center';
          ctx.fillText(labels[i] == null ? '' : labels[i], x + bw / 2, h - 8);
        });
      }
      function play() {
        done = false;
        hover = null;
        tip.classList.remove('show');
        if (reduceMotion) { done = true; draw(1, null); return; }
        raf(opts.duration || 800, function (t) { draw(t, null); }, function () { done = true; draw(1, null); });
      }
      function onMove(e) {
        if (!done) return;
        var r = canvas.getBoundingClientRect();
        var cw = r.width - pad.l - pad.r;
        var x = e.clientX - r.left - pad.l;
        var slot = cw / Math.max(1, data.length);
        var idx = clamp(Math.floor(x / slot), 0, data.length - 1);
        if (idx !== hover) {
          hover = idx;
          draw(1, idx);
          var g = canvas.getBoundingClientRect();
          tip.innerHTML = '<span class="ct-k">' + esc(labels[idx] || '') + '</span><div class="ct-row"><i style="background:' +
            (opts.color || css('--color-accent')) + '"></i>' + esc(opts.name || '') + '<b>' +
            (opts.format ? opts.format(data[idx]) : data[idx]) + '</b></div>';
          tip.style.left = clamp(pad.l + slot * idx + slot / 2, 66, g.width - 66) + 'px';
          tip.style.top = '6px';
          tip.classList.add('show');
        }
      }
      function onLeave() { hover = null; tip.classList.remove('show'); if (done) draw(1, null); }
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerleave', onLeave);
      if (window.ResizeObserver) new ResizeObserver(function () { draw(done ? 1 : 0.5, hover); }).observe(canvas);
      themeWatch(function () { draw(done ? 1 : 0.5, hover); });
      if (opts.animate === false || reduceMotion) { done = true; draw(1, null); } else play();
      return { el: canvas, replay: play };
    }

    /* ---------------- 环形 ---------------- */
    function donut(canvas, opts) {
      opts = opts || {};
      var value = opts.value == null ? 0 : opts.value;
      var target = value > 1 ? value / 100 : value;
      var wrap = ensureWrap(canvas);
      var current = 0;

      function draw(progress) {
        var g = setup(canvas);
        var ctx = g.ctx, w = g.w, h = g.h;
        var accent = opts.color || css('--color-accent') || '#2e9e6b';
        var track = css('--track') || 'rgba(0,0,0,.1)';
        var tertiary = css('--color-text-tertiary') || '#77777d';
        var sans = css('--font-sans') || 'sans-serif';
        var mono = css('--font-mono') || 'monospace';
        var size = Math.min(w, h);
        var cx = w / 2, cy = h / 2;
        var lw = Math.max(7, size * 0.085);
        var r = size / 2 - lw / 2 - 6;
        var v = target * progress;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = track;
        ctx.stroke();
        if (v > 0.001) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + v * Math.PI * 2);
          ctx.strokeStyle = accent;
          ctx.shadowColor = accent + '55';
          ctx.shadowBlur = 10;
          ctx.stroke();
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
        }
        var shown = opts.format ? opts.format(target * progress) : Math.round(target * progress * 100) + '%';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = css('--color-text-primary') || '#1c1c1e';
        ctx.font = '300 ' + Math.round(size * 0.2) + 'px ' + sans;
        ctx.fillText(shown, cx, cy - size * 0.03);
        ctx.fillStyle = tertiary;
        ctx.font = '600 9.5px ' + sans;
        ctx.fillText((opts.label || '').toUpperCase(), cx, cy + size * 0.14);
      }
      function play() {
        if (reduceMotion) { draw(1); return; }
        raf(opts.duration || 900, function (t) { draw(easeOutCubic(t)); });
      }
      if (window.ResizeObserver) new ResizeObserver(function () { draw(1); }).observe(canvas);
      themeWatch(function () { draw(1); });
      if (opts.animate === false || reduceMotion) draw(1); else play();
      return { el: canvas, replay: play };
    }

    /* ---------------- 迷你曲线 ---------------- */
    function spark(canvas, opts) {
      opts = opts || {};
      var data = (opts.data || []).slice();
      var wrap = ensureWrap(canvas);
      function draw(progress) {
        var g = setup(canvas);
        var ctx = g.ctx, w = g.w, h = g.h;
        var color = opts.color || css('--color-accent') || '#2e9e6b';
        var len = data.length;
        if (!len) return;
        var max = Math.max.apply(null, data), min = Math.min.apply(null, data);
        if (max === min) { max = min + 1; }
        var pad = 3;
        var px = function (i) { return pad + (w - pad * 2) * (len > 1 ? i / (len - 1) : 0.5); };
        var py = function (v) { return pad + (h - pad * 2) * (1 - (v - min) / (max - min)); };
        var pts = data.map(function (v, i) { return [px(i), py(v)]; });
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w * (0.2 + 0.8 * progress), h);
        ctx.clip();
        var grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, color + '44');
        grad.addColorStop(1, color + '00');
        ctx.beginPath();
        smoothPath(ctx, pts);
        ctx.lineTo(px(len - 1), h);
        ctx.lineTo(px(0), h);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.beginPath();
        smoothPath(ctx, pts);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
        var last = pts[pts.length - 1];
        ctx.beginPath();
        ctx.arc(last[0], last[1], 2.2, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      function play() { if (reduceMotion) { draw(1); return; } raf(700, function (t) { draw(easeOutCubic(t)); }); }
      if (window.ResizeObserver) new ResizeObserver(function () { draw(1); }).observe(canvas);
      themeWatch(function () { draw(1); });
      draw(opts.animate === false || reduceMotion ? 1 : 0.2);
      if (opts.animate !== false && !reduceMotion) play();
      return {
        el: canvas,
        setData: function (arr, animate) {
          data = (arr || []).slice();
          if (animate === false) draw(1); else play();
        }
      };
    }

    return { line: line, bars: bars, donut: donut, spark: spark };
  })();

  /* ==================================================================
     下拉窗（Popover）
     ================================================================== */
  var activePopover = null;
  function closePopover() {
    if (!activePopover) return;
    var p = activePopover;
    activePopover = null;
    p.el.classList.remove('open');
    p.trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', p.onOutside, true);
    document.removeEventListener('keydown', p.onKey);
    window.removeEventListener('scroll', p.onScroll);
    setTimeout(function () {
      if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
      if (p.opts.onClose) p.opts.onClose();
    }, 240);
  }
  function popover(trigger, opts) {
    opts = opts || {};
    if (activePopover && activePopover.trigger === trigger) { closePopover(); return null; }
    closePopover();
    var el = document.createElement('div');
    el.className = 'popover ' + (opts.className || '');
    el.setAttribute('role', 'dialog');
    el.innerHTML = opts.html || '';
    $$('.po-item', el).forEach(function (n, i) {
      if (!n.style.getPropertyValue('--i')) n.style.setProperty('--i', i);
    });
    el.style.visibility = 'hidden';
    document.body.appendChild(el);
    UI.mountIcons(el);

    var r = trigger.getBoundingClientRect();
    var pw = el.offsetWidth, ph = el.offsetHeight;
    // 默认右对齐触发点；若面板比按钮宽很多（右对齐会跑到按钮左侧很远），改为左对齐按钮
    var preferredLeft = r.right - pw;
    var alignLeft = opts.align === 'left' || preferredLeft < r.left - 8;
    var left = alignLeft ? r.left : preferredLeft;
    if (left + pw > window.innerWidth - 10) left = window.innerWidth - pw - 10;
    left = Math.max(10, left);
    var top = r.bottom + 8;
    var anchorX = (r.left + r.width / 2) < (left + pw / 2) ? '0%' : '100%';
    var origin = anchorX + ' 0%';
    if (top + ph > window.innerHeight - 10 && r.top - ph - 8 > 10) {
      top = r.top - ph - 8;
      origin = anchorX + ' 100%';
    }
    if (opts.width) el.style.width = opts.width + 'px';
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    el.style.setProperty('--po-origin', origin);
    el.style.visibility = '';
    trigger.setAttribute('aria-expanded', 'true');

    requestAnimationFrame(function () { el.classList.add('open'); });
    if (opts.onMount) opts.onMount(el, closePopover);

    function onOutside(e) {
      if (el.contains(e.target) || trigger.contains(e.target)) return;
      closePopover();
    }
    function onKey(e) { if (e.key === 'Escape') closePopover(); }
    // 只响应页面滚动；面板内或页面内其它元素（如控制台日志）的滚动不应关闭它
    function onScroll() { closePopover(); }
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    activePopover = { el: el, trigger: trigger, opts: opts, onOutside: onOutside, onKey: onKey, onScroll: onScroll };
    return { el: el, close: closePopover };
  }

  /* ==================================================================
     悬浮窗
     ================================================================== */
  var zTop = 50;
  function windowOpen(opts) {
    opts = opts || {};
    var stage = opts.stage;
    var layer = stage.querySelector('.stage-layer') || stage;
    var lr = layer.getBoundingClientRect();
    var w = opts.w || 360, h = opts.h || 260;
    var x = opts.x == null ? Math.max(12, (lr.width - w) / 2) : opts.x;
    var y = opts.y == null ? Math.max(12, (lr.height - h) / 2) : opts.y;

    var el = document.createElement('div');
    el.className = 'fw entering';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.zIndex = String(++zTop);
    el.innerHTML =
      '<div class="fw-head">' +
        '<div class="fw-dots">' +
          '<button class="fw-dot close" type="button" aria-label="关闭"></button>' +
          '<button class="fw-dot min" type="button" aria-label="最小化"></button>' +
          '<button class="fw-dot max" type="button" aria-label="最大化"></button>' +
        '</div>' +
        '<div class="fw-title">' + esc(opts.title || '') + '</div>' +
      '</div>' +
      '<div class="fw-body' + (opts.fill ? ' fill' : '') + '">' + (opts.html || '') + '</div>' +
      '<div class="fw-resize" aria-hidden="true"></div>';
    layer.appendChild(el);

    var maximized = false, saved = null, closed = false;
    var head = el.querySelector('.fw-head');
    var body = el.querySelector('.fw-body');

    function bringFront() {
      el.style.zIndex = String(++zTop);
      $$('.fw', layer).forEach(function (n) { n.classList.remove('active'); });
      el.classList.add('active');
    }
    function focusWin() {
      bringFront();
      if (opts.onFocus) opts.onFocus(api);
    }

    function closeWin() {
      if (closed) return;
      closed = true;
      el.classList.remove('minimizing');
      el.classList.add('closing');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        if (opts.onClose) opts.onClose(api);
      }, 250);
    }
    function minimizeWin() {
      el.classList.remove('entering');
      el.classList.add('minimizing');
      setTimeout(function () {
        el.style.display = 'none';
        if (opts.onMinimize) opts.onMinimize(api);
      }, 420);
    }
    function restoreWin() {
      el.style.display = '';
      void el.offsetWidth;
      requestAnimationFrame(function () {
        el.classList.remove('minimizing');
        bringFront();
      });
      if (opts.onRestore) opts.onRestore(api);
    }
    function toggleMax() {
      var r = layer.getBoundingClientRect();
      el.classList.add('anim-geom');
      if (!maximized) {
        saved = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height };
        el.style.left = '8px';
        el.style.top = '8px';
        el.style.width = (r.width - 16) + 'px';
        el.style.height = (r.height - 16) + 'px';
        maximized = true;
      } else {
        el.style.left = saved.left; el.style.top = saved.top;
        el.style.width = saved.width; el.style.height = saved.height;
        maximized = false;
      }
      setTimeout(function () { el.classList.remove('anim-geom'); }, 420);
    }

    el.querySelector('.fw-dot.close').addEventListener('click', closeWin);
    el.querySelector('.fw-dot.min').addEventListener('click', minimizeWin);
    el.querySelector('.fw-dot.max').addEventListener('click', toggleMax);
    el.addEventListener('pointerdown', bringFront);

    // 拖拽
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button, input, .fw-dot')) return;
      bringFront();
      var ir = el.getBoundingClientRect(), lr2 = layer.getBoundingClientRect();
      var ox = e.clientX - ir.left, oy = e.clientY - ir.top;
      el.classList.add('dragging');
      try { head.setPointerCapture(e.pointerId); } catch (err) {}
      function move(ev) {
        var nx = clamp(ev.clientX - lr2.left - ox, 0, lr2.width - 80);
        var ny = clamp(ev.clientY - lr2.top - oy, 0, lr2.height - 38);
        el.style.left = nx + 'px';
        el.style.top = ny + 'px';
      }
      function up() {
        el.classList.remove('dragging');
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
      }
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });

    // 调整大小
    var rz = el.querySelector('.fw-resize');
    rz.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      bringFront();
      var ir = el.getBoundingClientRect(), lr2 = layer.getBoundingClientRect();
      var sw = ir.width, sh = ir.height, sx = e.clientX, sy = e.clientY, sl = ir.left, st = ir.top;
      el.classList.add('resizing');
      try { rz.setPointerCapture(e.pointerId); } catch (err) {}
      function move(ev) {
        el.style.width = clamp(sw + ev.clientX - sx, 260, lr2.right - sl - 4) + 'px';
        el.style.height = clamp(sh + ev.clientY - sy, 150, lr2.bottom - st - 4) + 'px';
      }
      function up() {
        el.classList.remove('resizing');
        rz.removeEventListener('pointermove', move);
        rz.removeEventListener('pointerup', up);
        rz.removeEventListener('pointercancel', up);
      }
      rz.addEventListener('pointermove', move);
      rz.addEventListener('pointerup', up);
      rz.addEventListener('pointercancel', up);
    });

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        el.classList.remove('entering');
        bringFront();
      });
    });

    var api = {
      el: el, body: body, close: closeWin, minimize: minimizeWin, restore: restoreWin,
      toggleMax: toggleMax, focus: focusWin, layer: layer
    };
    if (opts.onMount) opts.onMount(el, api, body);
    return api;
  }

  /* ==================================================================
     毛玻璃控制台
     ================================================================== */
  function consolePanel(el, opts) {
    opts = opts || {};
    el.classList.add('console');
    var prompt = opts.prompt || '~ $';
    var hasHeader = opts.header !== false;
    var body = document.createElement('div');
    body.className = 'console-body';
    var inputWrap = document.createElement('div');
    inputWrap.className = 'console-input';
    inputWrap.innerHTML = '<span class="c-prompt">' + esc(prompt) + '</span>' +
      '<input type="text" spellcheck="false" autocomplete="off" aria-label="输入命令" placeholder="' + esc(opts.placeholder || '输入命令，回车执行（help 查看）') + '">' +
      '<span class="c-caret"></span>';
    var input = inputWrap.querySelector('input');
    var paused = false, timer = null, lines = 0;

    el.innerHTML = '';
    if (hasHeader) {
      var bar = document.createElement('div');
      bar.className = 'console-bar';
      bar.innerHTML = '<span class="cb-dot"></span><span class="cb-name">' + esc(opts.title || 'atlas@workspace') + '</span>' +
        '<span class="cb-right"><button type="button" class="btn ghost sm" data-c-pause>暂停</button>' +
        '<button type="button" class="btn ghost sm" data-c-clear>清空</button></span>';
      el.appendChild(bar);
      bar.querySelector('[data-c-pause]').addEventListener('click', function () {
        paused = !paused;
        this.textContent = paused ? '继续' : '暂停';
      });
      bar.querySelector('[data-c-clear]').addEventListener('click', function () { clear(); });
    }
    el.appendChild(body);
    el.appendChild(inputWrap);

    function pad(n) { return String(n).padStart(2, '0'); }
    function stamp() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
    function atBottom() { return body.scrollHeight - body.scrollTop - body.clientHeight < 48; }

    function add(level, text) {
      var stick = atBottom();
      var line = document.createElement('div');
      line.className = 'c-line';
      line.innerHTML = '<span class="c-time">' + stamp() + '</span>' +
        '<span class="c-level c-' + level + '">' + esc(level === 'cmd' ? '›' : level === 'ok' ? '✓' : level === 'warn' ? '!' : level === 'err' ? '✕' : '·') + '</span>' +
        '<span class="c-text">' + esc(text) + '</span>';
      body.appendChild(line);
      lines++;
      while (lines > 140 && body.firstChild) { body.removeChild(body.firstChild); lines--; }
      if (stick) body.scrollTop = body.scrollHeight;
      return line;
    }
    function clear() { body.innerHTML = ''; lines = 0; }

    var HELP = [
      'help        查看可用命令',
      'status      查看系统状态',
      'clear       清空控制台',
      'pause / resume  暂停或继续日志流',
      'uptime      运行时长',
      'whoami      当前身份',
      'echo <text> 回显内容'
    ];
    function run(cmd) {
      var raw = cmd.trim();
      if (!raw) return;
      if (!el._hist) el._hist = [];
      el._hist.push(raw);
      el._histIdx = null;
      add('cmd', raw);
      var parts = raw.split(/\s+/);
      var head = parts[0].toLowerCase();
      if (head === 'clear') { clear(); return; }
      if (head === 'help') { HELP.forEach(function (l) { add('dim', l); }); return; }
      if (head === 'status') {
        add('ok', 'services: web ✓  api ✓  worker ✓  db ✓');
        add('info', 'cpu 32% · mem 61% · connections 38 · p95 184ms');
        return;
      }
      if (head === 'uptime') { add('info', 'up 12 days, 04:21:07'); return; }
      if (head === 'whoami') { add('info', 'admin@atlas'); return; }
      if (head === 'echo') { add('info', parts.slice(1).join(' ')); return; }
      if (head === 'pause') { paused = true; add('warn', '日志流已暂停'); var pb = el.querySelector('[data-c-pause]'); if (pb) pb.textContent = '继续'; return; }
      if (head === 'resume') { paused = false; var rb = el.querySelector('[data-c-pause]'); if (rb) rb.textContent = '暂停'; add('ok', '日志流已继续'); return; }
      if (opts.onCommand) {
        var handled = opts.onCommand(raw, { add: add, clear: clear });
        if (handled) return;
      }
      add('err', 'command not found: ' + head + '  （输入 help 查看命令）');
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var v = input.value;
        input.value = '';
        run(v);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!el._hist) el._hist = [];
        if (el._histIdx == null) el._histIdx = el._hist.length;
        if (el._histIdx > 0) { el._histIdx--; input.value = el._hist[el._histIdx] || ''; }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (el._hist && el._histIdx != null && el._histIdx < el._hist.length - 1) {
          el._histIdx++;
          input.value = el._hist[el._histIdx] || '';
        } else { el._histIdx = null; input.value = ''; }
      }
    });

    // 日志流
    var samples = opts.samples || [
      ['ok', 'GET /api/orders 200 12ms'],
      ['info', 'GET /api/users?page=2 200 31ms'],
      ['ok', 'POST /api/orders 201 48ms'],
      ['warn', 'quota usage 82% on node-03'],
      ['info', 'GET /api/metrics/summary 200 7ms'],
      ['ok', 'sync backup snapshot -> 18.4 MB'],
      ['err', 'upstream timeout: gateway-02 (retry 1/3)'],
      ['ok', 'GET /api/health 200 2ms']
    ];
    var si = 0;
    if (opts.seed !== false) {
      (opts.seed || [
        ['dim', 'Atlas workspace shell · v2'],
        ['ok', 'console attached to node-01'],
        ['info', 'type "help" to list commands']
      ]).forEach(function (l) { add(l[0], l[1]); });
    }
    function tick() {
      if (!paused && opts.stream !== false) {
        var src = opts.generator ? opts.generator(si) : (function () { var s = samples[si % samples.length]; return s; })();
        si++;
        if (src) add(src[0], src[1]);
      }
    }
    var speed = opts.speed || 1150;
    timer = setInterval(tick, speed);

    var api = {
      add: add, clear: clear, input: input, body: body,
      pause: function () { paused = true; },
      resume: function () { paused = false; },
      destroy: function () { clearInterval(timer); }
    };
    return api;
  }

  /* ==================================================================
     状态栏
     ================================================================== */
  function statusbar(el) {
    if (!el || el._sb) return;
    el._sb = true;
    var clock = el.querySelector('[data-sb-clock]');
    var island = el.querySelector('.sb-island');
    var bars = $$('[data-sb-bar]', el);
    var vals = $$('[data-sb-val]', el);
    var sparkCanvas = el.querySelector('[data-sb-spark]');
    var valsNow = [34, 62];
    var sparkData = [];
    for (var i = 0; i < 14; i++) sparkData.push(40 + Math.sin(i * 0.7) * 10 + Math.random() * 12);
    var sp = sparkCanvas ? chart.spark(sparkCanvas, { data: sparkData, animate: true }) : null;
    function pad(n) { return String(n).padStart(2, '0'); }
    function tick() {
      if (clock) {
        var d = new Date();
        clock.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
      }
    }
    tick();
    var clockTimer = setInterval(tick, 1000);
    var metricTimer = setInterval(function () {
      valsNow = valsNow.map(function (v, idx) {
        var base = idx === 0 ? 34 : 62;
        return clamp(v + (Math.random() * 10 - 5), base - 12, base + 16);
      });
      bars.forEach(function (b, idx) {
        var v = valsNow[idx] || 50;
        b.style.width = Math.round(v) + '%';
        if (vals[idx]) vals[idx].textContent = Math.round(v) + '%';
      });
      sparkData.shift();
      sparkData.push(clamp(sparkData[sparkData.length - 1] + (Math.random() * 18 - 9), 15, 90));
      if (sp) sp.setData(sparkData, true);
    }, 2200);
    function onClick() {
      var open = island.classList.toggle('open');
      island.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    if (island) {
      island.addEventListener('click', onClick);
      island.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); }
      });
    }
    return {
      island: island,
      destroy: function () { clearInterval(clockTimer); clearInterval(metricTimer); }
    };
  }

  /* ==================================================================
     小工具：滑块 / 控制中心磁贴 / 错落
     ================================================================== */
  function bindRange(input) {
    if (!input || input._range) return;
    input._range = true;
    function paint() {
      var min = Number(input.min || 0), max = Number(input.max || 100);
      var pct = ((Number(input.value) - min) / (max - min)) * 100;
      input.style.setProperty('--val', pct + '%');
      var out = input.getAttribute('data-range-out');
      if (out) {
        var target = document.querySelector(out) || input.parentNode.querySelector('[data-range-val]');
        if (target) target.textContent = input.value + (input.getAttribute('data-range-suffix') || '');
      }
    }
    input.addEventListener('input', paint);
    paint();
  }
  function bindTile(tile) {
    if (!tile) return;
    tile.addEventListener('click', function () {
      var on = tile.classList.toggle('on');
      tile.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function stagger(root) {
    $$('.stagger-in', root || document).forEach(function (g) {
      Array.prototype.forEach.call(g.children, function (c, i) { c.style.setProperty('--i', i); });
    });
  }
  function init(root) {
    root = root || document;
    $$('.range', root).forEach(bindRange);
    $$('.cc-tile', root).forEach(bindTile);
    $$('[data-statusbar]', root).forEach(statusbar);
    stagger(root);
  }

  return {
    chart: chart,
    popover: popover,
    closePopover: closePopover,
    window: windowOpen,
    console: consolePanel,
    statusbar: statusbar,
    stagger: stagger,
    init: init
  };
})();
