/* 首帧前设置主题，避免闪白（独立文件以满足 CSP script-src 'self'） */
(function () {
  try {
    var q = new URLSearchParams(location.search).get('theme');
    var t = (q === 'light' || q === 'dark') ? q : (localStorage.getItem('atlas_theme') || 'light');
    document.documentElement.dataset.theme = t;
    if (!document.documentElement.dataset.palette) document.documentElement.dataset.palette = 'sprout';
  } catch (e) {}
})();
