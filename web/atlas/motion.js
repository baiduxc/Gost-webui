/* ==========================================================================
   Atlas UI · 动效层
   Motion.init() 会初始化 8 个交互；每个也可单独调用。
   依赖：tokens.css / motion.css / icons.js（图标按需）
   ========================================================================== */
'use strict';

var Motion = (function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var DUR_STAGGER = 300;

  /* ==================================================================
     1. 流体高亮
     ================================================================== */
  function initNav(root) {
    $$('.nav', root || document).forEach(function (nav) {
      if (nav._blob) return;
      var blob = document.createElement('span');
      blob.className = 'nav-blob';
      blob.setAttribute('aria-hidden', 'true');
      nav.insertBefore(blob, nav.firstChild);
      nav.classList.add('has-blob');
      nav._blob = blob;

      var raf = 0;
      function place(animate) {
        var active = nav.querySelector('a.active');
        var nb = nav.getBoundingClientRect();
        if (!active || !nb.width) return;
        var r = active.getBoundingClientRect();
        var x = r.left - nb.left + nav.scrollLeft;
        var y = r.top - nb.top + nav.scrollTop;
        if (!animate || !blob.classList.contains('is-ready')) {
          blob.style.transition = 'none';
          blob.style.width = r.width + 'px';
          blob.style.height = r.height + 'px';
          blob.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        } else {
          // 水滴：先瞬间拉到“旧位 ∪ 新位”，再用 520ms 收拢到目标
          var cur = blob.getBoundingClientRect();
          var left = Math.min(cur.left, r.left) - nb.left + nav.scrollLeft;
          var right = Math.max(cur.right, r.right) - nb.left + nav.scrollLeft;
          blob.style.transition = 'none';
          blob.style.height = r.height + 'px';
          blob.style.width = (right - left) + 'px';
          blob.style.transform = 'translate(' + left + 'px,' + y + 'px)';
          void blob.offsetWidth;
          blob.style.transition = '';
          blob.style.width = r.width + 'px';
          blob.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        }
        blob.classList.add('is-ready');
        if (nav.scrollWidth > nav.clientWidth + 2) {
          var want = x + r.width / 2 - nav.clientWidth / 2;
          if (Math.abs(want - nav.scrollLeft) > 4) nav.scrollLeft = Math.max(0, want);
        }
        if (!animate) {
          requestAnimationFrame(function () { blob.style.transition = ''; });
        }
      }

      function schedule(animate) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () { place(animate); });
      }

      schedule(false);
      nav.addEventListener('click', function () { setTimeout(function () { schedule(true); }, 0); });
      window.addEventListener('resize', function () { schedule(false); });

      if (window.MutationObserver) {
        var mo = new MutationObserver(function (list) {
          var relevant = list.some(function (m) {
            return m.type === 'attributes' && m.target.tagName === 'A' && /active/.test(m.attributeName);
          });
          var classChanged = list.some(function (m) { return m.type === 'attributes' && m.target.tagName === 'A'; });
          if (relevant || classChanged) schedule(true);
        });
        mo.observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
      }
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(function () { schedule(false); });
        ro.observe(nav);
      }
    });
  }

  /* ==================================================================
     2. 卡片追光（事件委托，重绘后仍生效）
     ================================================================== */
  function initSpotlight() {
    if (window._spotBound) return;
    window._spotBound = true;
    var raf = 0, current = null;
    function update(e) {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () {
        var card = e.target && e.target.closest ? e.target.closest('[data-spotlight]') : null;
        if (current && current !== card) { current.classList.remove('is-lit'); }
        current = card;
        if (!card) return;
        var r = card.getBoundingClientRect();
        card.classList.add('spotlight', 'is-lit');
        card.style.setProperty('--sx', (e.clientX - r.left) + 'px');
        card.style.setProperty('--sy', (e.clientY - r.top) + 'px');
        var c = card.getAttribute('data-spotlight');
        if (c) card.style.setProperty('--spot-color', c);
      });
    }
    document.addEventListener('pointermove', update, { passive: true });
    document.addEventListener('pointerout', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('[data-spotlight]') : null;
      if (card && (!e.relatedTarget || !card.contains(e.relatedTarget))) {
        card.classList.remove('is-lit');
        if (current === card) current = null;
      }
    });
  }

  /* ==================================================================
     3. 错落浮现
     ================================================================== */
  function initReveal(root) {
    root = root || document;
    if (root._revealBound) return;
    root._revealBound = true;
    $$('[data-reveal-group]', root).forEach(function (group) {
      var items = $$('[data-reveal]', group).filter(function (el) {
        return el.closest('[data-reveal-group]') === group;
      });
      items.forEach(function (el, i) {
        if (!el.style.getPropertyValue('--reveal-delay')) {
          el.style.setProperty('--reveal-delay', (i * DUR_STAGGER) + 'ms');
        }
      });
    });
    if (reduce) {
      $$('[data-reveal]', root).forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    if (!('IntersectionObserver' in window)) {
      $$('[data-reveal]', root).forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('is-in');
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    $$('[data-reveal]', root).forEach(function (el) { io.observe(el); });
  }

  /* ==================================================================
     4. 原位展开
     ================================================================== */
  var openScene = null;
  function initExpand(root) {
    if (window._expandBound) return;
    window._expandBound = true;
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest && e.target.closest('[data-expand]');
      if (!trigger) return;
      if (e.target.closest('button, a, input, select, textarea') && !e.target.closest('[data-expand-self]')) return;
      if (trigger._expanding) return;
      expand(trigger);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openScene) closeScene();
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-expand][role=button]')) {
        e.preventDefault(); e.target.click();
      }
    });
  }

  function expand(card) {
    if (openScene) return;
    var rect = card.getBoundingClientRect();
    var scene = document.createElement('div');
    scene.className = 'expand-scene';
    scene.setAttribute('role','dialog');
    scene.setAttribute('aria-label', card.getAttribute('aria-label') || '详情');
    var holder = document.createElement('div');
    holder.className = 'expand-holder';
    holder.style.cssText = 'left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;';

    var clone = card.cloneNode(true);
    clone.removeAttribute('data-expand');
    clone.classList.remove('is-placeholder');
    clone.classList.add('expand-card');
    var close = document.createElement('button');
    close.className = 'expand-close';
    close.setAttribute('aria-label', '关闭');
    close.innerHTML = svgOf('x');
    holder.appendChild(clone);
    holder.appendChild(close);
    scene.appendChild(holder);
    scene.setAttribute('data-ui-portal','');
    document.body.appendChild(scene);
    close.focus({preventScroll:true});

    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    card.classList.add('is-placeholder');
    card._expanding = true;
    openScene = { scene: scene, holder: holder, card: card, close: close };

    function targetRect() {
      // 大面板而不是硬铺满：宽度最多 980，高度最多 680，居中展示，避免内容少时大片留白
      var w = Math.min(980, window.innerWidth - 40);
      var h = Math.min(680, window.innerHeight - 40);
      return { left: (window.innerWidth - w) / 2, top: (window.innerHeight - h) / 2, width: w, height: h };
    }

    requestAnimationFrame(function () {
      var t = targetRect();
      holder.style.left = t.left + 'px';
      holder.style.top = t.top + 'px';
      holder.style.width = t.width + 'px';
      holder.style.height = t.height + 'px';
      scene.classList.add('open');
      holder.tabIndex = -1;
      holder.focus({ preventScroll: true });
    });

    function closeScene() {
      if (!openScene) return;
      var o = openScene;
      openScene = null;
      var r = card.getBoundingClientRect();
      holder.style.left = r.left + 'px';
      holder.style.top = r.top + 'px';
      holder.style.width = r.width + 'px';
      holder.style.height = r.height + 'px';
      scene.classList.remove('open');
      setTimeout(function () {
        if (scene.parentNode) scene.parentNode.removeChild(scene);
        card.classList.remove('is-placeholder');
        card._expanding = false;
        document.body.style.overflow = prevOverflow;
        try { card.focus({ preventScroll: true }); } catch (err) {}
      }, 440);
    }

    scene.addEventListener('click', function (e) {
      if (e.target === scene || e.target.closest('.expand-close')) closeScene();
    });
    scene._close = closeScene;
  }

  function closeScene() { if (openScene && openScene.scene._close) openScene.scene._close(); }

  /* ==================================================================
     5. 定价卡选中
     ================================================================== */
  function initPricing(root) {
    $$('.pricing', root || document).forEach(function (group) {
      if (group._bound) return;
      group._bound = true;
      group.addEventListener('click', function (e) {
        var card = e.target.closest('.price-card');
        if (!card) return;
        var was = card.classList.contains('selected');
        $$('.price-card', group).forEach(function (c) {
          c.classList.remove('selected');
          c.setAttribute('aria-pressed', 'false');
        });
        if (!was) {
          card.classList.add('selected');
          card.setAttribute('aria-pressed', 'true');
        }
      });
    });
  }

  /* ==================================================================
     6. 一键总览（FLIP）
     ================================================================== */
  function initOverview(root) {
    $$('[data-overview]', root || document).forEach(function (wrap) {
      if (wrap._bound) return;
      wrap._bound = true;
      var stage = wrap.querySelector('.overview-stage');
      var cards = $$('.ov-card', stage);
      var btn = wrap.querySelector('[data-overview-btn]');
      var hint = wrap.querySelector('.overview-hint');
      if (!stage || !cards.length) return;
      cards.forEach(function (c, i) { c.style.setProperty('--i', i); });

      function flip(toGrid) {
        var first = cards.map(function (c) { return c.getBoundingClientRect(); });
        wrap.classList.toggle('is-grid', toGrid);
        if (btn) btn.textContent = toGrid ? '收起' : '总览';
        if (hint) hint.textContent = toGrid ? '点击任意卡片放大查看' : '点击「总览」把卡片摊开';
        var last = cards.map(function (c) { return c.getBoundingClientRect(); });
        cards.forEach(function (c, i) {
          var dx = first[i].left - last[i].left;
          var dy = first[i].top - last[i].top;
          var sx = last[i].width ? first[i].width / last[i].width : 1;
          var sy = last[i].height ? first[i].height / last[i].height : 1;
          c.style.transition = 'none';
          c.style.transformOrigin = 'top left';
          c.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')';
        });
        void stage.offsetWidth;
        requestAnimationFrame(function () {
          cards.forEach(function (c) {
            c.style.transition = 'transform .55s var(--ease-fluid)';
            c.style.transform = '';
          });
          setTimeout(function () {
            cards.forEach(function (c) {
              c.style.transition = '';
              c.style.transform = '';
              c.style.transformOrigin = '';
            });
          }, 620);
        });
      }

      if (btn) btn.addEventListener('click', function () { flip(!wrap.classList.contains('is-grid')); });
      cards.forEach(function (c) {
        c.setAttribute('role', 'button');
        c.tabIndex = 0;
        c.addEventListener('click', function () {
          if (wrap.classList.contains('is-grid')) expand(c);
        });
        c.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (wrap.classList.contains('is-grid')) expand(c); }
        });
      });
    });
  }

  /* ==================================================================
     7. 透视轮播
     ================================================================== */
  function initCarousel(root) {
    $$('[data-carousel]', root || document).forEach(function (wrap) {
      if (wrap._bound) return;
      wrap._bound = true;
      var cards = $$('.carousel-card', wrap);
      var dots = $$('.carousel-dots button', wrap);
      var prev = wrap.querySelector('[data-prev]');
      var next = wrap.querySelector('[data-next]');
      var layers = [wrap.querySelector('.bg-a'), wrap.querySelector('.bg-b')];
      var aura = wrap.hasAttribute('data-aura') ? document.querySelector('.carousel-aura') : null;
      var auraLayers = aura ? [aura.querySelector('.a'), aura.querySelector('.b')] : null;
      var auraActive = 0;
      var index = cards.findIndex(function (c) { return c.classList.contains('is-active'); });
      if (index < 0) index = Math.floor(cards.length / 2);
      var activeLayer = 0;
      var n = cards.length;

      function gradientOf(i) {
        var color = cards[i].getAttribute('data-color') || 'var(--color-accent)';
        return 'radial-gradient(120% 100% at 14% 0%, color-mix(in srgb, ' + color + ' 18%, transparent), transparent 58%),' +
               'radial-gradient(100% 90% at 92% 100%, color-mix(in srgb, ' + color + ' 12%, transparent), transparent 55%),' +
               'var(--color-bg)';
      }

      function pageGradient(i) {
        var color = cards[i].getAttribute('data-color') || 'var(--color-accent)';
        return 'radial-gradient(85% 62% at 16% 0%, color-mix(in srgb, ' + color + ' 40%, transparent), transparent 70%),' +
               'radial-gradient(75% 62% at 94% 100%, color-mix(in srgb, ' + color + ' 25%, transparent), transparent 64%),' +
               'transparent';
      }
      function paintAura(first) {
        if (!auraLayers) return;
        var g = pageGradient(index);
        if (first) {
          auraLayers[0].style.background = g;
          auraLayers[0].classList.add('on');
          return;
        }
        var incoming = 1 - auraActive;
        auraLayers[incoming].style.background = g;
        auraLayers[incoming].classList.add('on');
        auraLayers[auraActive].classList.remove('on');
        auraActive = incoming;
      }
      function paint(first) {
        var g = gradientOf(index);
        paintAura(first);
        if (first) {
          layers[0].style.background = g;
          layers[0].classList.add('on');
          return;
        }
        var incoming = 1 - activeLayer;
        layers[incoming].style.background = g;
        layers[incoming].classList.add('on');
        layers[activeLayer].classList.remove('on');
        activeLayer = incoming;
      }

      function render() {
        cards.forEach(function (c, i) {
          var off = i - index;
          if (off > n / 2) off -= n;
          if (off < -n / 2) off += n;
          var abs = Math.abs(off);
          var x = off * 200;
          var ry = off * -36;
          var z = -abs * 130;
          var s = abs === 0 ? 1 : abs === 1 ? 0.84 : 0.7;
          var op = abs > 2 ? 0 : abs === 0 ? 1 : abs === 1 ? 0.66 : 0.3;
          c.style.transform = 'translate(-50%,-50%) translateX(' + x + 'px) translateZ(' + z + 'px) rotateY(' + ry + 'deg) scale(' + s + ')';
          c.style.opacity = op;
          c.style.zIndex = String(20 - abs);
          c.style.pointerEvents = abs > 2 ? 'none' : 'auto';
          c.classList.toggle('is-active', off === 0);
        });
        dots.forEach(function (d, i) {
          d.classList.toggle('on', i === index);
          d.setAttribute('aria-current', i === index ? 'true' : 'false');
        });
      }

      function go(i, user) {
        if (n === 0) return;
        index = (i + n) % n;
        paint(false);
        render();
        if (user && wrap._onChange) wrap._onChange(index);
      }

      dots.forEach(function (d, i) { d.addEventListener('click', function () { go(i, true); }); });
      if (prev) prev.addEventListener('click', function () { go(index - 1, true); });
      if (next) next.addEventListener('click', function () { go(index + 1, true); });
      cards.forEach(function (c, i) {
        c.addEventListener('click', function () {
          if (i !== index) go(i, true);
        });
      });

      // 键盘
      wrap.tabIndex = 0;
      wrap.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1, true); }
        if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1, true); }
      });

      // 拖拽 / 滑动
      var startX = 0, dragging = false, moved = false;
      wrap.addEventListener('pointerdown', function (e) {
        if (e.target.closest('button')) return;
        startX = e.clientX; dragging = true; moved = false;
      });
      wrap.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        if (Math.abs(e.clientX - startX) > 6) moved = true;
      });
      function end(e) {
        if (!dragging) return;
        dragging = false;
        var dx = e.clientX - startX;
        if (Math.abs(dx) > 48) go(index + (dx < 0 ? 1 : -1), true);
        else if (moved) { /* 轻点不切换 */ }
      }
      wrap.addEventListener('pointerup', end);
      wrap.addEventListener('pointercancel', function () { dragging = false; });
      wrap.addEventListener('pointerleave', function () { dragging = false; });

      paint(true);
      render();
      window.addEventListener('resize', function () { render(); });
      if (aura && 'IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) {
          entries.forEach(function (en) { aura.classList.toggle('visible', en.isIntersecting); });
        }, { threshold: 0.18 }).observe(wrap);
      } else if (aura) {
        aura.classList.add('visible');
      }
    });
  }

  /* ==================================================================
     8. 玻璃停靠栏
     ================================================================== */
  function initDock(root) {
    $$('[data-dock]', root || document).forEach(function (dock) {
      if (dock._bound) return;
      dock._bound = true;
      var items = $$('.dock-item', dock);
      items.forEach(function (it, i) { it.style.setProperty('--dock-stagger', (i * 28) + 'ms'); });
      dock.addEventListener('pointermove', function (e) {
        items.forEach(function (it) {
          var r = it.getBoundingClientRect();
          var d = Math.abs(e.clientX - (r.left + r.width / 2));
          var scale = d < 36 ? 1.3 : d < 84 ? 1.16 : d < 140 ? 1.06 : 1;
          var lift = scale > 1 ? -9 - (scale - 1) * 22 : -9;
          it.style.transitionDelay = '0ms';
          it.style.transform = 'translateY(' + lift + 'px) scale(' + scale + ')';
        });
      });
      dock.addEventListener('pointerleave', function () {
        items.forEach(function (it) { it.style.transform = ''; it.style.transitionDelay = ''; });
      });
      dock.addEventListener('click', function (e) {
        var it = e.target.closest('.dock-item');
        if (!it) return;
        var label = it.getAttribute('data-label');
        if (label && window.UI && UI.toast) UI.toast(label);
        else if (window.Motion && Motion.onDock) Motion.onDock(it);
      });
    });
  }

  /* ==================================================================
     初始化
     ================================================================== */
  function init(root) {
    root = root || document;
    document.body.classList.add('motion-on');
    initNav(root);
    initSpotlight();
    initReveal(root);
    initExpand(root);
    initPricing(root);
    initOverview(root);
    initCarousel(root);
    initDock(root);
  }

  return {
    init: init,
    nav: initNav,
    spotlight: initSpotlight,
    reveal: initReveal,
    expand: expand,
    close: closeScene,
    pricing: initPricing,
    overview: initOverview,
    carousel: initCarousel,
    dock: initDock,
    reduced: reduce
  };
})();

/* 展示层微交互，可逐个绑定和销毁。 */
Motion.effect=function(root){
  const btn=root.querySelector('button'),face=root.querySelector('[data-face]');
  const kind=root.dataset.effect, alt=root.hasAttribute('data-alt');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const events=new AbortController(), opts={signal:events.signal};
  const primary=face.textContent,secondary=root.dataset.next;
  const loop=['ticker','wave','typing','pulse'].includes(kind);
  let frame,active=false;
  function place(e){
    const rect=btn.getBoundingClientRect();
    return [e.clientX-rect.left,e.clientY-rect.top,rect.width,rect.height];
  }
  if(['magnet','tilt'].includes(kind)){
    btn.addEventListener('pointermove',e=>{
      if(reduced.matches||e.pointerType==='touch')return;
      const [x,y,w,h]=place(e),dx=x/w-.5,dy=y/h-.5;
      face.style.transform=kind==='tilt'
        ?`perspective(480px) rotateX(${-dy*32}deg) rotateY(${dx*36}deg)`
        :`translate(${dx*38}px,${dy*28}px)`;
    },opts);
    btn.addEventListener('pointerleave',()=>face.style.removeProperty('transform'),opts);
  }
  function textFrame(from,to){
    const start=performance.now(),letters=Array.from(to);
    function draw(time){
      const p=Math.min(1,Math.max(0,(time-start)/850));
      if(reduced.matches||p>=1){face.textContent=to;return;}
      face.textContent=kind==='countup'?
        Math.round(+from+(+to-from)*(1-(1-p)**3)).toLocaleString('en-US'):
        letters.map((letter,i)=>i<Math.floor(letters.length*p)?letter:'0123456789ABCDEF'[Math.floor(Math.random()*16)]).join('');
      frame=requestAnimationFrame(draw);
    }
    frame=requestAnimationFrame(draw);
  }
  function toggle(e){
    cancelAnimationFrame(frame);
    active=!active;
    btn.setAttribute('aria-pressed',active);
    root.classList.toggle('is-on',active);
    if(loop){
      btn.textContent=active?'播放':'暂停';
      return;
    }
    const next=active?secondary:primary;
    if(kind==='ripple'){
      const [x,y,w,h]=place(e);
      btn.style.setProperty('--fx-x',(e.detail?x:w/2)+'px');
      btn.style.setProperty('--fx-y',(e.detail?y:h/2)+'px');
    }
    if(kind==='countup'||kind==='scramble'){
      if(!reduced.matches)textFrame(active?primary:secondary,next);
      else face.textContent=next;
    }else if(kind==='flip'){
      btn.setAttribute('aria-label',next);
    }else{
      const label=face.querySelector('[data-label]');
      (label||face).textContent=next;
      if(kind==='success'||kind==='shake'){
        face.querySelector('.icon').outerHTML=UI.icon(active?'check':(kind==='success'?'save':'bell'));
      }
    }
    root.classList.remove('playing');
    if(!reduced.matches){void root.offsetWidth;root.classList.add('playing');}
  }
  if(loop){
    btn.setAttribute('aria-label','暂停或播放动画');
    if(reduced.matches){btn.disabled=true;btn.textContent='已减少动效';}
    reduced.addEventListener('change',()=>{
      btn.disabled=reduced.matches;
      btn.textContent=reduced.matches?'已减少动效':active?'播放':'暂停';
    },opts);
  }
  btn.addEventListener('click',toggle,opts);
  return {play:()=>btn.click(),destroy(){cancelAnimationFrame(frame);events.abort();root.classList.remove('playing');}};
};
