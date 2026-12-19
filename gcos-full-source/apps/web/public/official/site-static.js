/* 静态官网交互，四件事：语言下拉、移动端菜单、产品 Tab、FAQ 折叠。没有路由、没有状态管理。 */
(function () {
  document.documentElement.classList.add('tabs-ready', 'faq-ready');

  var btn = document.querySelector('.lang-btn');
  var menu = document.querySelector('[data-lang-menu]');
  if (btn && menu) {
    btn.addEventListener('click', function (e) { e.stopPropagation(); menu.classList.toggle('open'); });
    document.addEventListener('click', function () { menu.classList.remove('open'); });
  }

  var navBtn = document.querySelector('.v2-menu');
  var nav = document.querySelector('.v2-nav-links');
  if (navBtn && nav) navBtn.addEventListener('click', function () { nav.classList.toggle('open'); });

  /* 产品 Tab */
  var tabs = [].slice.call(document.querySelectorAll('[data-action="site-tab"]'));
  var panels = [].slice.call(document.querySelectorAll('.v2-tab-panel'));
  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      var k = t.getAttribute('data-tab');
      tabs.forEach(function (x) { x.classList.toggle('on', x === t); });
      panels.forEach(function (p) { p.classList.toggle('on', p.getAttribute('data-panel') === k); });
    });
  });

  /* FAQ：点击标题展开 / 收起，首个默认展开 */
  var faqs = [].slice.call(document.querySelectorAll('[data-action="faq-toggle"]'));
  faqs.forEach(function (h) {
    h.addEventListener('click', function () {
      var item = h.parentNode;
      item.classList.toggle('open');
    });
  });
  if (faqs.length) faqs[0].parentNode.classList.add('open');
})();
