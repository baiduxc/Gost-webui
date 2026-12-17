/* ==========================================================================
   Atlas UI · 行为库（无依赖，file:// 可直接运行）
   UI.toast / UI.modal / UI.confirm / UI.drawer / UI.select / UI.tooltip
   UI.password / UI.otp / UI.tags / UI.upload / UI.tree / UI.pager / UI.tabs
   约定：所有浮层挂到 <body data-ui-portal>，避免 backdrop-filter 劫持 fixed
   ========================================================================== */
'use strict';

var UI = (function () {
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var uid = 0;
  function nextId(p) { uid += 1; return (p || 'ui') + '-' + uid; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }
  function icon(name, cls) { return svgOf(name, cls); }

  /* ------------------------------------------------------------ 浮层基础 */
  var stack = [];
  function inertOthers(overlay) {
    var prev = new Map();
    Array.prototype.forEach.call(document.body.children, function (node) {
      if (node === overlay) return;
      if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'LINK') return;
      prev.set(node, node.hasAttribute('inert'));
      node.setAttribute('inert', '');
    });
    overlay._inertPrev = prev;
  }
  function restoreInert(overlay) {
    if (!overlay._inertPrev) return;
    overlay._inertPrev.forEach(function (wasInert, node) {
      if (!wasInert) node.removeAttribute('inert');
    });
    overlay._inertPrev = null;
  }
  function pushOverlay(o) { stack.push(o); inertOthers(o.el); }
  function popOverlay(o) {
    stack = stack.filter(function (x) { return x !== o; });
    $$('.select.open', o.el).forEach(function (n) { n._selectClose(); });
    closeAllMenus();
    restoreInert(o.el);
  }
  function topOverlay() { return stack[stack.length - 1] || null; }
  document.addEventListener('keydown', function (e) {
    var top = topOverlay();
    if (e.key === 'Tab' && top) {
      var nodes = focusables(top.el);
      if (!nodes.length) return;
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || !nodes.includes(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
      return;
    }
    if (e.key !== 'Escape') return;
    if ($('.select.open, .dropdown.open')) {
      closeAllMenus();
      $$('.select.open').forEach(function (n) { n._selectClose(); });
      return;
    }
    if (top && top.onEscape) { e.preventDefault(); top.onEscape(); }
    else {
      closeAllMenus();
      $$('.select').forEach(function (n) { if (n._selectClose) n._selectClose(); });
    }
  });

  function focusables(root) {
    return $$('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])', root)
      .filter(function (n) { return n.offsetParent !== null || n === document.activeElement; });
  }

  /* ------------------------------------------------------------ Toast */
  var toastHost = null;
  function ensureToastHost() {
    if (toastHost && document.body.contains(toastHost)) return toastHost;
    toastHost = el('<div class="toast-stack" data-ui-portal role="status" aria-live="polite"></div>');
    document.body.appendChild(toastHost);
    return toastHost;
  }
  function toast(msg, type, ms) {
    var host = ensureToastHost();
    var t = el('<div class="toast ' + (type || 'ok') + '">' + esc(msg) + '</div>');
    host.appendChild(t);
    setTimeout(function () {
      t.style.opacity = '0';
      t.style.transition = 'opacity .18s ease';
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 200);
    }, ms || 2800);
    return t;
  }

  /* ------------------------------------------------------------ Modal */
  var modalEl = null;
  var modalPrevFocus = null;
  function closeModal() {
    if (!modalEl) return;
    var m = modalEl; modalEl = null;
    m.classList.remove('open');
    var entry = m._entry;
    m.parentNode && m.parentNode.removeChild(m);
    if (entry) popOverlay(entry);
    if (m._onClose) m._onClose();
    if (modalPrevFocus && modalPrevFocus.isConnected) { try { modalPrevFocus.focus(); } catch (e) {} }
  }
  function modal(opts) {
    opts = opts || {};
    closeModal();
    modalPrevFocus = document.activeElement;
    var box = el(
      '<div class="modal-box' + (opts.wide ? ' wide' : '') + (opts.narrow ? ' narrow' : '') + '">' +
        '<button class="modal-close" type="button" aria-label="关闭弹窗">×</button>' +
        (opts.title ? '<h2>' + esc(opts.title) + '</h2>' : '') +
        (opts.desc ? '<p class="modal-desc">' + esc(opts.desc) + '</p>' : '') +
        '<div class="modal-body">' + (opts.body || '') + '</div>' +
        (opts.actions ? '<div class="modal-actions">' + opts.actions.map(function (a, i) {
          return '<button type="button" class="btn ' + (a.variant || '') + ' ' + (a.size || '') + '" data-action="' + i + '">' +
            (a.icon ? icon(a.icon) : '') + esc(a.label) + '</button>';
        }).join('') + '</div>' : '') +
      '</div>'
    );
    modalEl = el('<div class="modal" data-ui-portal role="dialog" aria-modal="true"></div>');
    modalEl.appendChild(box);
    document.body.appendChild(modalEl);
    modalEl.setAttribute('aria-label', opts.title || (box.querySelector('h2') || {}).textContent || '对话框');
    modalEl._onClose = opts.onClose;
    var entry = { el: modalEl, onEscape: function () { opts.onCancel ? opts.onCancel() : closeModal(); } };
    modalEl._entry = entry;
    pushOverlay(entry);
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) { opts.onCancel ? opts.onCancel() : closeModal(); }
    });
    box.querySelector('.modal-close').addEventListener('click', function () {
      opts.onCancel ? opts.onCancel() : closeModal();
    });
    $$('.modal-actions [data-action]', box).forEach(function (b, i) {
      b.addEventListener('click', function () {
        var a = opts.actions[i];
        if (a && a.onClick) a.onClick(b);
      });
    });
    mountIcons(box);
    bindAll(box);
    if (opts.onMount) opts.onMount(box, { close: closeModal });
    box.tabIndex = -1;
    requestAnimationFrame(function () { if (!box.contains(document.activeElement)) (focusables(box).find(n => n.matches('input, textarea, select')) || box).focus({ preventScroll: true }); });
    return { el: box, close: closeModal };
  }

  /* ------------------------------------------------------------ Confirm */
  function confirmBox(opts) {
    opts = typeof opts === 'string' ? { message: opts } : (opts || {});
    return new Promise(function (resolve) {
      var done = function (v) { closeModal(); resolve(v); };
      var m = modal({
        narrow: true,
        body: '<div class="confirm-box">' +
          '<h2>' + esc(opts.title || '确认操作') + '</h2>' +
          '<p class="confirm-msg">' + esc(opts.message || '').replace(/\n/g, '<br>') + '</p>' +
          '<div class="confirm-actions">' +
            '<button type="button" class="btn secondary sm" data-r="0">' + esc(opts.cancelText || '取消') + '</button>' +
            '<button type="button" class="btn sm ' + (opts.danger ? 'danger' : '') + '" data-r="1">' + esc(opts.okText || '确定') + '</button>' +
          '</div></div>',
        onMount: function (box) {
          $$('[data-r]', box).forEach(function (b) {
            b.addEventListener('click', function () { done(b.getAttribute('data-r') === '1'); });
          });

        },
        onCancel: function () { done(false); }
      });
      return m;
    });
  }

  /* ------------------------------------------------------------ Drawer */
  var drawerEl = null, drawerPrevFocus = null;
  function closeDrawer() {
    if (!drawerEl) return;
    var d = drawerEl; drawerEl = null;
    d.classList.remove('open');
    if (d._entry) popOverlay(d._entry);
    d.inert = true;
    setTimeout(function () {
      if (d.parentNode) d.parentNode.removeChild(d);
    }, 220);
    if (drawerPrevFocus && drawerPrevFocus.isConnected) { try { drawerPrevFocus.focus(); } catch (e) {} }
  }
  function drawer(opts) {
    opts = opts || {};
    closeDrawer();
    drawerPrevFocus = document.activeElement;
    var sizeCls = opts.size === 'sm' ? ' sm' : opts.size === 'lg' ? ' lg' : '';
    var panel = el(
      '<aside class="drawer-panel" role="dialog" aria-modal="true">' +
        '<header class="drawer-head">' +
          '<div class="drawer-head-text">' +
            '<h2>' + esc(opts.title || '') + '</h2>' +
            (opts.desc ? '<p class="desc">' + esc(opts.desc) + '</p>' : '') +
          '</div>' +
          '<button class="drawer-close" type="button" aria-label="关闭抽屉">' + icon('x') + '</button>' +
        '</header>' +
        '<div class="drawer-body">' + (opts.body || '') + '</div>' +
        (opts.footer ? '<footer class="drawer-foot">' + opts.footer + '</footer>' : '') +
      '</aside>'
    );
    drawerEl = el('<div class="drawer' + sizeCls + '" data-ui-portal></div>');
    drawerEl.appendChild(el('<div class="drawer-scrim"></div>'));
    panel.setAttribute('aria-label', opts.title || '抽屉');
    drawerEl.appendChild(panel);
    document.body.appendChild(drawerEl);
    var entry = { el: drawerEl, onEscape: function () { (opts.onCancel || closeDrawer)(); } };
    drawerEl._entry = entry;
    pushOverlay(entry);
    requestAnimationFrame(function () { if (drawerEl === entry.el) drawerEl.classList.add('open'); });
    drawerEl.querySelector('.drawer-scrim').addEventListener('click', function () { (opts.onCancel || closeDrawer)(); });
    panel.querySelector('.drawer-close').addEventListener('click', function () { (opts.onCancel || closeDrawer)(); });
    mountIcons(panel);
    bindAll(panel);
    if (opts.onMount) opts.onMount(panel, { close: closeDrawer });
    panel.tabIndex = -1;
    requestAnimationFrame(function () { panel.focus({ preventScroll: true }); });
    return { el: panel, close: closeDrawer };
  }

  /* ------------------------------------------------------------ Dropdown */
  function closeAllMenus() {
    $$('.dropdown-menu.open').forEach(function (m) {
      m.classList.remove('open');
      m.style.position = '';
      m.style.left = '';
      m.style.top = '';
      var dd = m._owner;
      if (dd && dd.isConnected) { dd.appendChild(m); dd.querySelector('.dropdown-toggle').setAttribute('aria-expanded','false'); }
      else if (m.parentNode === document.body) m.parentNode.removeChild(m);
    });
    $$('.dropdown.open').forEach(function (d) { d.classList.remove('open'); });
  }
  function positionMenu(menu, trigger) {
    menu.style.left = '0px'; menu.style.top = '0px';
    var r = trigger.getBoundingClientRect();
    var mr = menu.getBoundingClientRect();
    var left = r.right - mr.width;
    if (left < 8) left = 8;
    var top = r.bottom + 6;
    if (top + mr.height > window.innerHeight - 8) top = Math.max(8, r.top - mr.height - 6);
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
  }
  function bindDropdowns(root) {
    $$('.dropdown', root).forEach(function (dd) {
      if (dd._bound) return;
      dd._bound = true;
      var trigger = dd.querySelector('.dropdown-toggle');
      var menu = dd.querySelector('.dropdown-menu');
      if (!trigger || !menu) return;
      trigger.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var open = menu.classList.contains('open');
        closeAllMenus();
        if (open) return;
        menu.setAttribute('data-ui-portal','');
        if (!menu._owner) menu._owner = dd;
        if (menu.parentNode !== document.body) document.body.appendChild(menu);
        menu.style.position = 'fixed';
        menu.classList.add('open');
        dd.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        menu.style.zIndex = topOverlay() ? 'calc(var(--z-modal) + 1)' : '';
        positionMenu(menu, trigger);
      });
      menu.addEventListener('click', function (e) {
        if (e.target.closest('button, a')) {
          setTimeout(closeAllMenus, 0);
        }
      });
    });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.dropdown')) closeAllMenus();
    $$('.select').forEach(function (n) {
      if (n._selectClose && !n.contains(e.target) && !e.target.closest('.select-panel')) n._selectClose();
    });
  });
  window.addEventListener('resize', closeAllMenus);
  window.addEventListener('scroll', function () {
    closeAllMenus();
    // 打开的下拉：滚动时关闭，避免错位
    $$('.select').forEach(function (n) { if (n._selectClose && n.classList.contains('open')) n._selectClose(); });
  }, { passive: true });

  /* ------------------------------------------------------------ Tooltip */
  var tipEl = null;
  function bindTooltips(root) {
    $$('[data-tip]', root).forEach(function (t) {
      if (t._tipBound) return;
      t._tipBound = true;
      var show = function () {
        hideTip();
        var txt = t.getAttribute('data-tip');
        if (!txt) return;
        tipEl = el('<div class="tip" data-ui-portal role="tooltip">' + esc(txt) + '</div>');
        document.body.appendChild(tipEl);
        var r = t.getBoundingClientRect();
        var tr = tipEl.getBoundingClientRect();
        var left = r.left + r.width / 2 - tr.width / 2;
        left = Math.max(8, Math.min(left, window.innerWidth - tr.width - 8));
        var top = r.top - tr.height - 8;
        var below = false;
        if (top < 8) { top = r.bottom + 8; below = true; }
        tipEl.style.left = Math.round(left) + 'px';
        tipEl.style.top = Math.round(top) + 'px';
        tipEl.classList.toggle('below', below);
        tipEl.style.setProperty('--arrow-x', (r.left + r.width / 2 - left) + 'px');
        requestAnimationFrame(function () { if (tipEl) tipEl.classList.add('show'); });
      };
      t.addEventListener('mouseenter', show);
      t.addEventListener('focus', show);
      t.addEventListener('mouseleave', hideTip);
      t.addEventListener('blur', hideTip);
    });
  }
  function hideTip() {
    if (tipEl && tipEl.parentNode) tipEl.parentNode.removeChild(tipEl);
    tipEl = null;
  }

  /* ------------------------------------------------------------ Select */
  function select(root, cfg) {
    cfg = cfg || {};
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    var multiple = !!cfg.multiple;
    var options = (cfg.options || []).slice();
    var value = multiple ? (Array.isArray(cfg.value) ? cfg.value.slice() : []) : (cfg.value == null ? '' : cfg.value);
    var open = false;
    var cursor = -1;
    var query = '';

    node.classList.add('select');
    if (cfg.small) node.classList.add('sm');
    node.innerHTML =
      '<button type="button" class="select-trigger" aria-haspopup="listbox">' +
        '<span class="select-value"></span>' +
        '<span class="select-caret">' + icon('chevron') + '</span>' +
      '</button>' +
      '<div class="select-panel" role="presentation">' +
        (cfg.searchable ? '<div class="select-search"><input class="input sm" type="text" placeholder="搜索…" aria-label="搜索选项"></div>' : '') +
        '<div class="select-options" role="listbox"' + (multiple ? ' aria-multiselectable="true"' : '') + '></div>' +
        '<div class="select-empty hidden">无匹配项</div>' +
      '</div>';

    var trigger = node.querySelector('.select-trigger');
    var valueEl = node.querySelector('.select-value');
    var panel = node.querySelector('.select-panel');
    var optionsEl = node.querySelector('.select-options');
    var emptyEl = node.querySelector('.select-empty');
    var searchEl = node.querySelector('.select-search input');

    function selectedOptions() {
      return options.filter(function (o) { return multiple ? value.indexOf(o.value) >= 0 : o.value === value; });
    }
    function renderValue() {
      var sel = selectedOptions();
      valueEl.className = 'select-value' + (sel.length ? '' : ' placeholder');
      if (!sel.length) {
        valueEl.textContent = cfg.placeholder || '请选择';
      } else if (multiple) {
        valueEl.className = 'select-value';
        valueEl.innerHTML = '<span class="select-tags">' + sel.map(function (o) {
          return '<span class="tag">' + esc(o.label) + '</span>';
        }).join('') + '</span>';
      } else {
        valueEl.textContent = sel[0].label;
      }
    }
    function filtered() {
      if (!query) return options;
      var q = query.toLowerCase();
      return options.filter(function (o) { return String(o.label).toLowerCase().indexOf(q) >= 0; });
    }
    function renderOptions() {
      var list = filtered();
      cursor = Math.min(cursor, list.length - 1);
      optionsEl.innerHTML = list.map(function (o, i) {
        return '<button type="button" class="option' + (i === cursor ? ' cursor' : '') + '" role="option" data-value="' + esc(o.value) + '"' +
          ' aria-selected="' + (multiple ? value.indexOf(o.value) >= 0 : o.value === value) + '"' + (o.disabled ? ' disabled' : '') + '>' +
          '<span class="option-check">' + icon('check') + '</span>' +
          '<span class="option-label">' + esc(o.label) + '</span>' +
          (o.sub ? '<span class="option-sub">' + esc(o.sub) + '</span>' : '') +
        '</button>';
      }).join('');
      emptyEl.classList.toggle('hidden', list.length > 0);
    }
    function openPanel() {
      if (open || cfg.disabled) return;
      $$('.select.open').forEach(function (n) { if (n._selectClose) n._selectClose(); });
      closeAllMenus();
      if (searchEl) { searchEl.value = ''; query = ''; }
      open = true;
      node.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      cursor = Math.max(0, filtered().findIndex(function (o) {
        return multiple ? value.indexOf(o.value) >= 0 : o.value === value;
      }));
      renderOptions();
      // 浮层挂到 body：避开卡片 backdrop-filter / 表格 overflow 造成的裁剪与坐标劫持
      panel.setAttribute('data-ui-portal','');
      document.body.appendChild(panel);
      panel.classList.add('fixed', 'open');
      if (topOverlay()) panel.style.zIndex = 'calc(var(--z-modal) + 1)';
      positionPanel();
      if (searchEl) setTimeout(function () { if (open) searchEl.focus(); }, 20);
    }
    function positionPanel() {
      var r = node.getBoundingClientRect();
      var below = window.innerHeight - r.bottom;
      var up = below < 250 && r.top > 250;
      panel.style.width = Math.round(r.width) + 'px';
      panel.style.left = Math.round(r.left) + 'px';
      panel.style.top = up ? 'auto' : Math.round(r.bottom + 6) + 'px';
      panel.style.bottom = up ? Math.round(window.innerHeight - r.top + 6) + 'px' : 'auto';
      panel.classList.toggle('up', up);
    }
    function closePanel() {
      if (!open) return;
      open = false;
      node.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      panel.classList.remove('open', 'fixed');
      panel.style.cssText = '';
      node.appendChild(panel);
    }
    node._selectClose = closePanel;
    function choose(o) {
      if (o.disabled) return;
      if (multiple) {
        var i = value.indexOf(o.value);
        if (i >= 0) value.splice(i, 1); else value.push(o.value);
      } else {
        value = o.value;
        closePanel();
      }
      renderValue(); renderOptions();
      if (cfg.onChange) cfg.onChange(multiple ? value.slice() : value, o);
    }
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      if (open) closePanel(); else openPanel();
    });
    optionsEl.addEventListener('click', function (e) {
      var b = e.target.closest('.option');
      if (!b) return;
      var o = options.filter(function (x) { return String(x.value) === b.getAttribute('data-value'); })[0];
      if (o) choose(o);
    });
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        query = searchEl.value.trim();
        cursor = 0;
        renderOptions();
      });
      searchEl.addEventListener('click', function (e) { e.stopPropagation(); });
    }
    function onKey(e) {
      if (e.isComposing) return;
      var list = filtered();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) return openPanel();
        if (!list.length) return;
        cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        renderOptions();
        var c = optionsEl.querySelector('.option.cursor');
        if (c) c.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!open) return openPanel();
        if (list[cursor]) choose(list[cursor]);
      } else if (e.key === 'Escape' || e.key === 'Tab') {
        if (open && e.key === 'Escape') e.stopPropagation();
        closePanel();
        trigger.focus({preventScroll:true});
      }
    }
    trigger.addEventListener('keydown', onKey);
    if (searchEl) searchEl.addEventListener('keydown', onKey);
    trigger.disabled = !!cfg.disabled;
    trigger.setAttribute('aria-expanded','false');
    renderValue(); renderOptions();
    return {
      el: node,
      getValue: function () { return multiple ? value.slice() : value; },
      setValue: function (v) { value = multiple ? (v || []).slice() : v; renderValue(); renderOptions(); },
      setOptions: function (list) { options = (list || []).slice(); renderValue(); renderOptions(); },
      close: closePanel
    };
  }

  /* ------------------------------------------------------------ Listbox（静态标记 + 语义） */
  function listbox(root, cfg) {
    cfg = cfg || {};
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    var multiple = !!cfg.multiple;
    var items = $$('.listbox-item', node);
    function selected() {
      return items.filter(function (i) { return i.getAttribute('aria-selected') === 'true'; });
    }
    function syncCount() {
      var vals = selected().map(function (i) { return i.getAttribute('data-value'); });
      var foot = node.querySelector('[data-listbox-count]');
      if (foot) foot.textContent = vals.length;
      return vals;
    }
    function emit() {
      var vals = syncCount();
      if (cfg.onChange) cfg.onChange(multiple ? vals : (vals[0] || null));
    }
    items.forEach(function (item) {
      item.addEventListener('click', function () {
        if (!multiple) {
          items.forEach(function (i) { i.setAttribute('aria-selected', 'false'); });
          item.setAttribute('aria-selected', 'true');
        } else {
          item.setAttribute('aria-selected', item.getAttribute('aria-selected') === 'true' ? 'false' : 'true');
        }
        emit();
      });
    });
    var search = node.querySelector('.listbox-search input');
    if (search) {
      search.addEventListener('input', function () {
        var q = search.value.trim().toLowerCase();
        items.forEach(function (i) {
          i.classList.toggle('hidden', q && String(i.textContent).toLowerCase().indexOf(q) < 0);
        });
        var visible = items.filter(function (i) { return !i.classList.contains('hidden'); }).length;
        var empty = node.querySelector('.listbox-empty');
        if (empty) empty.classList.toggle('hidden', visible > 0);
      });
    }
    syncCount();
    return { el: node, getValue: function () { return selected().map(function (i) { return i.getAttribute('data-value'); }); } };
  }

  /* ------------------------------------------------------------ Password */
  function password(root, cfg) {
    cfg = cfg || {};
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    var input = node.querySelector('input');
    var toggle = node.querySelector('.pw-toggle');
    var field = node.closest('.field') || node.parentNode;
    var strength = field.querySelector('.pw-strength');
    var rules = $$('.pw-rules li', field);
    if (toggle && input) {
      toggle.addEventListener('click', function () {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        toggle.innerHTML = icon(show ? 'eyeOff' : 'eye');
        toggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
        toggle.setAttribute('aria-pressed', show ? 'true' : 'false');
        input.focus();
      });
    }
    function score(v) {
      var s = 0;
      if (v.length >= 8) s++;
      if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
      if (/\d/.test(v)) s++;
      if (/[^A-Za-z0-9]/.test(v)) s++;
      return Math.min(4, s);
    }
    function update() {
      var v = input ? input.value : '';
      var s = score(v);
      if (strength) {
        var bars = $$('i', strength);
        var lv = strength.querySelector('.lv');
        bars.forEach(function (b, i) {
          b.className = '';
          if (i < s) b.className = 'on' + (s <= 1 ? ' bad' : s === 2 ? ' warn' : '');
        });
        if (lv) lv.textContent = v ? ['太弱', '偏弱', '一般', '较强', '很强'][s] : '—';
      }
      if (rules.length) {
        rules.forEach(function (li) {
          var k = li.getAttribute('data-rule');
          var ok = false;
          if (k === 'len') ok = v.length >= 8;
          else if (k === 'case') ok = /[a-z]/.test(v) && /[A-Z]/.test(v);
          else if (k === 'num') ok = /\d/.test(v);
          else if (k === 'sym') ok = /[^A-Za-z0-9]/.test(v);
          li.classList.toggle('ok', ok);
        });
      }
      if (cfg.onInput) cfg.onInput(v, s);
    }
    if (input) input.addEventListener('input', update);
    update();
    return { el: node, score: function () { return score(input.value); } };
  }

  /* ------------------------------------------------------------ OTP */
  function otp(root, cfg) {
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    var inputs = $$('input', node);
    inputs.forEach(function (inp, i) {
      inp.addEventListener('input', function () {
        inp.value = inp.value.replace(/\D/g, '').slice(0, 1);
        if (inp.value && inputs[i + 1]) inputs[i + 1].focus();
        change();
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !inp.value && inputs[i - 1]) inputs[i - 1].focus();
        if (e.key === 'ArrowLeft' && inputs[i - 1]) { e.preventDefault(); inputs[i - 1].focus(); }
        if (e.key === 'ArrowRight' && inputs[i + 1]) { e.preventDefault(); inputs[i + 1].focus(); }
      });
      inp.addEventListener('paste', function (e) {
        var txt = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
        if (!txt) return;
        e.preventDefault();
        for (var k = 0; k < inputs.length; k++) {
          if (txt[k] != null) inputs[k].value = txt[k];
        }
        inputs[Math.min(inputs.length - 1, txt.length)].focus();
        change();
      });
    });
    function change() {
      var v = inputs.map(function (i) { return i.value; }).join('');
      if (cfg && cfg.onChange) cfg.onChange(v);
    }
    return { el: node, value: function () { return inputs.map(function (i) { return i.value; }).join(''); } };
  }

  /* ------------------------------------------------------------ Tags input */
  function tags(root, cfg) {
    cfg = cfg || {};
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    var input = node.querySelector('input');
    var values = (cfg.value || []).slice();
    function render() {
      $$('.tag', node).forEach(function (t) { t.parentNode.removeChild(t); });
      values.forEach(function (v, i) {
        var t = el('<span class="tag">' + esc(v) + '<button type="button" aria-label="移除 ' + esc(v) + '">' + icon('x', 'sm') + '</button></span>');
        t.querySelector('button').addEventListener('click', function () { values.splice(i, 1); render(); emit(); });
        node.insertBefore(t, input);
      });
    }
    function emit() { if (cfg.onChange) cfg.onChange(values.slice()); }
    function add(raw) {
      var v = String(raw).trim().replace(/,$/, '');
      if (!v) return;
      if (values.indexOf(v) >= 0) return;
      values.push(v); input.value = ''; render(); emit();
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input.value); }
      else if (e.key === 'Backspace' && !input.value && values.length) { values.pop(); render(); emit(); }
    });
    input.addEventListener('blur', function () { if (input.value) add(input.value); });
    node.addEventListener('click', function (e) { if (e.target === node) input.focus(); });
    input.addEventListener('focus', function () { node.classList.add('focus'); });
    input.addEventListener('blur', function () { node.classList.remove('focus'); });
    render();
    return { el: node, getValue: function () { return values.slice(); }, setValue: function (v) { values = (v || []).slice(); render(); } };
  }

  /* ------------------------------------------------------------ Upload */
  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    var u = ['KB', 'MB', 'GB'], i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < 2);
    return n.toFixed(n >= 10 ? 0 : 1) + ' ' + u[i];
  }
  function upload(root, cfg) {
    cfg = cfg || {};
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    var input = node.querySelector('input[type="file"]');
    var list = node.parentNode.querySelector('[data-upload-list]') || node.querySelector('[data-upload-list]');
    var files = [];
    function renderList() {
      if (!list) return;
      list.innerHTML = files.map(function (f, i) {
        return '<div class="upload-item">' + icon('file', 'sm') +
          '<span class="up-name">' + esc(f.name) + '</span>' +
          '<span class="up-size">' + fmtSize(f.size) + '</span>' +
          '<button type="button" class="up-del" data-i="' + i + '" aria-label="移除文件">' + icon('x', 'sm') + '</button></div>';
      }).join('');
      $$('.up-del', list).forEach(function (b) {
        b.addEventListener('click', function () {
          files.splice(Number(b.getAttribute('data-i')), 1);
          renderList();
          if (cfg.onChange) cfg.onChange(files.slice());
        });
      });
    }
    function addFiles(fl) {
      Array.prototype.forEach.call(fl, function (f) {
        if (input && input.accept === 'image/*' && !f.type.startsWith('image/')) { toast('请选择图片文件', 'warn'); return; }
        files.push(f);
      });
      renderList();
      if (cfg.onChange) cfg.onChange(files.slice());
    }
    node.addEventListener('click', function (e) { if (input && e.target !== input) input.click(); });
    node.addEventListener('keydown', function (e) {
      if (e.target === node && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); input.click(); }
    });
    if (input) {
      input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
    }
    ['dragenter', 'dragover'].forEach(function (t) {
      node.addEventListener(t, function (e) { e.preventDefault(); node.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      node.addEventListener(t, function (e) { e.preventDefault(); node.classList.remove('drag'); });
    });
    node.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
    renderList();
    return { getFiles: function () { return files.slice(); } };
  }

  /* ------------------------------------------------------------ Tree */
  function tree(root, cfg) {
    cfg = cfg || {};
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    function syncDown(li, checked) {
      $$('input[type="checkbox"]', li).forEach(function (cb) { cb.checked = checked; cb.indeterminate = false; });
    }
    function syncUp() {
      $$('li.tree-node', node).forEach(function (li) {
        var kids = li.querySelectorAll(':scope > ul > li input[type="checkbox"]');
        if (!kids.length) return;
        var cb = li.querySelector(':scope > .tree-row input[type="checkbox"]');
        if (!cb) return;
        var all = Array.prototype.every.call(kids, function (k) { return k.checked; });
        var some = Array.prototype.some.call(kids, function (k) { return k.checked || k.indeterminate; });
        cb.checked = all;
        cb.indeterminate = !all && some;
      });
    }
    $$('.tree-toggle', node).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        var ul = btn.closest('.tree-node').querySelector(':scope > ul');
        if (ul) ul.hidden = expanded;
      });
    });
    if (cfg.cascade) {
      $$('input[type="checkbox"]', node).forEach(function (cb) {
        cb.addEventListener('change', function () {
          var li = cb.closest('.tree-node');
          if (li) syncDown(li, cb.checked);
          syncUp();
          if (cfg.onChange) cfg.onChange(getChecked());
        });
      });
      syncUp();
    }
    function getChecked() {
      return $$('input[type="checkbox"]:checked', node).map(function (c) { return c.value; });
    }
    return { el: node, getChecked: getChecked };
  }

  /* ------------------------------------------------------------ Pager */
  function pager(root, cfg) {
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    cfg = cfg || {};
    var total = Math.max(1, Math.ceil((cfg.total || 0) / Math.max(1,cfg.pageSize || 10)));
    var limit = n => Math.min(total, Math.max(1, Math.floor(Number(n)||1)));
    var page = limit(cfg.page);
    var variant = ['round','outline','simple','jump','text'].includes(cfg.variant)?cfg.variant:'default';
    function setPage(value,silent){
      const next=limit(value);
      if(page===next)return;
      const focused=node.contains(document.activeElement);
      page=next;
      render();
      if(focused)node.querySelector('[aria-current],input,button:not(:disabled)')?.focus({preventScroll:true});
      if(!silent&&cfg.onChange)cfg.onChange(page);
    }
    function render(){
      const text=variant==='text';
      const button=(n,html,label='')=>`<button type="button" data-p="${n}" ${n<1||n>total?'disabled':''} ${n===page?'aria-current="page"':''} aria-label="${label||'第 '+n+' 页'}">${html}</button>`;
      const parts=[button(page-1,text?'上一页':icon('chevronLeft','sm'),'上一页')];
      if(variant==='jump'){
        parts.push(`<input type="number" aria-label="跳转页码" min="1" max="${total}" value="${page}"><span>/ ${total}</span>`);
      }else if(variant==='simple'||text){
        parts.push(`<output>${page} / ${total}</output>`);
      }else{
        let last=0;
        for(const n of new Set([1,page-1,page,page+1,total])){
          if(n<1||n>total)continue;
          if(last&&n>last+1)parts.push('<span class="gap">…</span>');
          parts.push(button(n,n));last=n;
        }
      }
      parts.push(button(page+1,text?'下一页':icon('chevronRight','sm'),'下一页'));
      node.className='pager pager-'+variant;
      node.innerHTML=parts.join('');
      $$('button[data-p]',node).forEach(b=>b.onclick=()=>setPage(b.dataset.p));
      const jump=$('input',node);
      if(jump){
        jump.onchange=()=>{setPage(jump.value);jump.value=page;};
        jump.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();jump.onchange();}};
      }
    }
    render();
    return {el:node,setPage,getPage:()=>page};
  }

  /* ------------------------------------------------------------ Tabs */
  function tabs(root, cfg) {
    var node = typeof root === 'string' ? $(root) : root;
    if (!node) return null;
    cfg = cfg || {};
    var btns = $$('button', node);
    function activate(b) {
      btns.forEach(function (x) { x.classList.remove('active'); x.setAttribute('aria-selected', 'false'); });
      b.classList.add('active');
      b.setAttribute('aria-selected', 'true');
      if (cfg.onChange) cfg.onChange(b.getAttribute('data-tab'), b);
    }
    btns.forEach(function (b) { b.addEventListener('click', function () { activate(b); }); });
    return { el: node, activate: activate };
  }

  /* ------------------------------------------------------------ 表格多选 */
  function tableSelect(table, cfg) {
    cfg = cfg || {};
    var all = table.querySelector('thead input[type="checkbox"]');
    var rows = $$('tbody input[type="checkbox"]', table);
    function selected() {
      return $$('tbody tr', table).filter(function (tr, i) { return rows[i] && rows[i].checked; });
    }
    function update() {
      var sel = selected();
      $$('tbody tr', table).forEach(function (tr, i) {
        if (rows[i]) tr.classList.toggle('selected', rows[i].checked);
      });
      if (all) {
        all.checked = sel.length > 0 && sel.length === rows.length;
        all.indeterminate = sel.length > 0 && sel.length < rows.length;
      }
      if (cfg.onChange) cfg.onChange(sel.length, sel);
    }
    if (all) {
      all.addEventListener('change', function () {
        rows.forEach(function (r) { r.checked = all.checked; });
        update();
      });
    }
    rows.forEach(function (r) { r.addEventListener('change', update); });
    update();
    return { getSelected: selected, update: update };
  }

  /* ------------------------------------------------------------ 杂项 */
  function mountIcons(root) { renderIcons(root || document); }

  // 选择器同时匹配 root 自身：组件根节点（如 #permTree[data-tree]）也能被初始化
  function selfAnd(root, sel) {
    var out = $$(sel, root);
    if (root && root.nodeType === 1 && root.matches && root.matches(sel)) out.unshift(root);
    return out;
  }
  function bindAll(root) {
    root = root || document;
    mountIcons(root);
    selfAnd(root, '[data-tip]').forEach(function (n) { bindTooltips(n.parentNode); });
    selfAnd(root, '.dropdown').forEach(function (n) { bindDropdowns(n.parentNode); });
    selfAnd(root, '.pw').forEach(function (p) { if (!p._pwDone) { p._pwDone = true; password(p); } });
    selfAnd(root, '.otp').forEach(function (o) { if (!o._otpDone) { o._otpDone = true; otp(o); } });
    selfAnd(root, '.tags-field').forEach(function (t) {
      if (t._tagsDone) return;
      t._tagsDone = true;
      var dv = t.getAttribute('data-value');
      tags(t, { value: dv ? dv.split(',').map(function (x) { return x.trim(); }).filter(Boolean) : [] });
    });
    selfAnd(root, '.upload').forEach(function (u) { if (!u._uploadDone) { u._uploadDone = true; upload(u); } });
    selfAnd(root, '[data-tree]').forEach(function (t) {
      // 内容被重新渲染（li 数量变化）时需要重新绑定，否则级联/半选会失效
      var count = t.querySelectorAll('li').length;
      if (t._treeDone && t._treeCount === count) return;
      t._treeDone = true;
      t._treeCount = count;
      tree(t, { cascade: t.getAttribute('data-tree') !== 'plain' });
    });
  }

  function copy(text) {
    var done = function () { toast('已复制到剪贴板'); };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { if (!document.execCommand('copy')) throw Error(); done(); } catch (e) { toast('复制失败，请手动复制', 'err'); }
      document.body.removeChild(ta);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done).catch(fallback);
    else fallback();
  }

  const palettes = { pine: '松影', sprout: '初芽', ink: '墨石', sky: '晴空' };
  // 4.4 旧标识只在读取时接受，切换、复制和导出都使用新标识。
  const legacyPalettes = { atlas: 'pine', wechat: 'sprout', uber: 'ink', arco: 'sky' };
  function paletteKey(value) {
    if (Object.hasOwn(palettes, value)) return value;
    return Object.hasOwn(legacyPalettes, value) ? legacyPalettes[value] : undefined;
  }
  function palette(name) {
    const html = document.documentElement;
    name = paletteKey(name);
    if (name) {
      html.dataset.palette = name;
      try { localStorage.setItem('atlas_palette', name); } catch {}
    }
    const current = paletteKey(html.dataset.palette) || 'pine';
    $$('.at-palette-trigger').forEach(btn=>{
      btn.querySelector('b').textContent = palettes[current];
      btn.setAttribute('aria-label','切换配色，当前为' + palettes[current]);
    });
    $$('.at-palette-options [data-swatch]').forEach(btn=>{
      const on = btn.dataset.swatch === current;
      btn.setAttribute(btn.getAttribute('role') === 'menuitemradio' ? 'aria-checked' : 'aria-pressed', String(on));
    });
    return current;
  }

  function palettePicker(root, {variant='menu'}={}) {
    const tiles = variant === 'tiles';
    const picker = document.createElement('div');
    picker.className = tiles ? 'at-palette-tiles' : 'dropdown at-palette';
    const options = document.createElement('div');
    options.className = 'at-palette-options' + (tiles ? '' : ' dropdown-menu');
    options.setAttribute('role',tiles ? 'group' : 'menu');
    options.setAttribute('aria-label','配色方案');
    options.innerHTML = Object.entries(palettes).map(([key,name])=>
      '<button type="button" data-swatch="'+key+'"'+(tiles?'':' role="menuitemradio" tabindex="-1"')+'>'+
      '<span class="at-swatch" aria-hidden="true"></span><span>'+name+'</span>'+
      '<span class="menu-check">'+icon('check')+'</span></button>').join('');
    let trigger;
    if (!tiles) {
      options.id = nextId('ui-palette-menu');
      trigger = el('<button type="button" class="btn secondary sm dropdown-toggle at-palette-trigger" '+
        'title="切换配色" aria-haspopup="menu" aria-controls="'+options.id+'" aria-expanded="false">'+
        '<span class="at-swatch" aria-hidden="true"></span><b></b>'+icon('chevron')+'</button>');
      picker.append(trigger);
    }
    picker.append(options);
    root.replaceChildren(picker);
    palette();
    if (trigger) {
      bindDropdowns(root);
      trigger.addEventListener('click',()=>{
        if (options.classList.contains('open')) options.querySelector('[aria-checked="true"]').focus({preventScroll:true});
      });
      trigger.onkeydown=e=>{
        if (e.key==='ArrowDown'||e.key==='ArrowUp') { e.preventDefault(); trigger.click(); }
      };
      options.onkeydown=e=>{
        const buttons = Array.from(options.children);
        const index = buttons.indexOf(e.target);
        if (e.key==='Escape'||e.key==='Tab') {
          e.stopPropagation();
          closeAllMenus();
          trigger.focus({preventScroll:true});
          return;
        }
        const step = {ArrowDown:1, ArrowUp:-1, Home:-index, End:buttons.length-1-index}[e.key];
        if (step!=null) {
          e.preventDefault();
          buttons[(index+step+buttons.length)%buttons.length].focus();
        }
      };
    }
    options.onclick=e=>{
      const btn = e.target.closest('[data-swatch]');
      if (!btn) return;
      palette(btn.dataset.swatch);
      if (trigger) trigger.focus({preventScroll:true});
    };
    return {destroy(){
      if (trigger && options.classList.contains('open')) closeAllMenus();
      picker.remove();
    }};
  }

  function theme(mode) {
    if (mode) {
      document.documentElement.setAttribute('data-theme', mode);
      try { localStorage.setItem('atlas_theme', mode); } catch {}
    }
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    $$('[data-theme-toggle]').forEach(function (b) {
      b.innerHTML = icon(cur === 'dark' ? 'sun' : 'moon');
      b.setAttribute('aria-label', cur === 'dark' ? '切换到浅色' : '切换到深色');
    });
    return cur;
  }
  function initTheme() {
    const query = new URLSearchParams(location.search);
    const html = document.documentElement;
    function preferred(key, valid, fallback) {
      const requested = query.get(key);
      if (valid(requested)) return requested;
      if (valid(html.dataset[key])) return html.dataset[key];
      try {
        const saved = localStorage.getItem('atlas_'+key);
        if (valid(saved)) return saved;
      } catch {}
      return fallback;
    }
    html.dataset.theme = preferred('theme',v=>v==='light'||v==='dark','light');
    html.dataset.palette = paletteKey(preferred('palette',paletteKey,'pine'));
    try {
      const saved = localStorage.getItem('atlas_palette');
      if (Object.hasOwn(legacyPalettes, saved)) localStorage.setItem('atlas_palette', legacyPalettes[saved]);
    } catch {}
    theme();
    palette();
    $$('[data-theme-toggle]').forEach(function (b) {
      b.addEventListener('click', function () { theme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); });
    });
  }

  /* 顶栏滚动磨砂 */
  function initScrollShade() {
    var apply = function () {
      document.body.classList.toggle('scrolled', (window.scrollY || document.documentElement.scrollTop) > 4);
    };
    window.addEventListener('scroll', apply, { passive: true });
    apply();
  }

  function init(root) {
    initTheme();
    initScrollShade();
    bindAll(root || document);
  }

  return {
    $: $, $$: $$, esc: esc, el: el, icon: icon, uid: nextId,
    init: init, mountIcons: mountIcons, bindAll: bindAll,
    toast: toast, modal: modal, closeModal: closeModal, confirm: confirmBox,
    drawer: drawer, closeDrawer: closeDrawer,
    select: select, listbox: listbox, tooltip: bindTooltips,
    password: password, otp: otp, tags: tags, upload: upload,
    tree: tree, pager: pager, tabs: tabs, tableSelect: tableSelect,
    copy: copy, theme: theme, palette: palette, palettePicker: palettePicker, fmtSize: fmtSize
  };
})();
