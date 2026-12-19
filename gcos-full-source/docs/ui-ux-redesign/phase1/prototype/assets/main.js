/* GCOS Phase 1 prototype — controller: routing, shell, all interactions. No persistence. */
(function () {
  'use strict';
  const g = window.__gcos;
  const PAGES = window.__gcosPages;
  const { $, $$, esc, icon, D, LOGO, toast, S } = g;

  const scopeOf = (route) => {
    if (route.indexOf('/public') === 0) return 'public';
    if (route.indexOf('/w3') === 0) return 'w3';
    if (route.indexOf('/storefront') === 0) return 'storefront';
    if (route.indexOf('/merchant') === 0) return 'merchant';
    if (route.indexOf('/platform') === 0) return 'platform';
    return 'public';
  };
  const pageKey = (route) => {
    if (PAGES[route]) return route;
    if (route === '/' || route === '') return '/public/home';
    return '/public/home';
  };

  function navMarkup(scope) {
    if (scope !== 'merchant' && scope !== 'platform') return '';
    const groups = D.nav[scope];
    return `<div class="nav">${groups.map(([gname, items]) => `
      <div class="nav-group"><div class="nav-group-name">${esc(gname)}</div>
      ${items.map(([label, href]) => {
        const active = S.route === href.slice(1);
        return `<a class="nav-item ${active?'active':''}" href="${href}" title="${esc(label)}">${icon(scope==='platform'&&gname==='平台概览'?'monitor':(gname==='资金与结算'||gname==='财务观察')?'coin':'grid')}<span>${esc(label)}</span>${label.indexOf('受限')>=0?'<span class="nav-badge">受限</span>':''}</a>`;
      }).join('')}</div>`).join('')}</div>`;
  }

  function shell(scope) {
    const isApp = scope === 'merchant' || scope === 'platform';
    if (!isApp) return '';
    const label = scope === 'platform' ? '平台管理后台' : '商户后台';
    return `<div class="sidebar ${S.collapsed?'collapsed':''}" id="sidebar">
        <div class="brand">${LOGO}<span>${label}<small class="sub">${scope==='platform'?'PLATFORM ADMIN':'MERCHANT CONSOLE'}</small></span></div>
        ${navMarkup(scope)}
        <div class="sidebar-foot">GCOS Console · v1.0<br/>Design Prototype</div>
      </div>
      <div class="mobile-mask" id="mobileMask"></div>
      <div class="main">
        <header class="topbar">
          <button class="icon-btn" id="navToggle" aria-label="切换导航">${icon('menu')}</button>
          <div class="search">${icon('search')}<input placeholder="搜索商户 / 订单 / 商品…" aria-label="全局搜索" id="globalSearch"/></div>
          <span class="env-chip"><i class="dot"></i>隔离环境已连接</span>
          <div class="notif-wrap"><button class="icon-btn" data-demo-action="打开通知中心" aria-label="通知">${icon('bell')}<span class="notif-badge">3</span></button></div>
          <div class="user-chip" data-demo-action="用户菜单"><span class="avatar">${scope==='platform'?'管':'商'}</span><span class="meta">${scope==='platform'?'GCOS 演示管理员':'墨白工作室'}<small>${scope==='platform'?'platform_admin':'merchant_owner'}</small></span></div>
        </header>
        <main class="content fade-in" id="content"></main>
      </div>`;
  }

  function render() {
    const route = pageKey(S.route);
    const scope = scopeOf(S.route);
    const app = $('#app');
    if (scope === 'merchant' || scope === 'platform') {
      app.className = 'app';
      app.innerHTML = shell(scope);
      $('#content').innerHTML = PAGES[route]();
    } else {
      app.className = '';
      app.innerHTML = `<div class="fade-in">${PAGES[route]()}</div>`;
    }
    if (scope === 'w3') renderW3Panels();
    bind();
    window.scrollTo(0, 0);
  }

  function renderW3Panels() {
    // Panel toggles for mobile handled in bind via buttons injected here.
    const w3 = $('.w3-toolbar');
    if (w3 && !$('#w3PanelToggles')) {
      const t = document.createElement('div');
      t.id = 'w3PanelToggles';
      t.innerHTML = `<button class="btn btn-secondary btn-sm" data-panel="left">组件</button><button class="btn btn-secondary btn-sm" data-panel="right">属性</button>`;
      w3.insertBefore(t, w3.firstChild);
    }
  }

  // ---------- event delegation (bound once, survives re-render) ----------
  let bound = false;
  function bind() {
    if (bound) return; bound = true;
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeydown);
  }

  function onClick(e) {
    const t = e.target;
    const el = (sel) => t.closest(sel);

    // nav links & hash links work natively; close mobile nav
    if (el('[data-panel]')) {
      const side = el('[data-panel]').dataset.panel === 'left' ? '#w3Left' : '#w3Right';
      $(side) && $(side).classList.toggle('open-panel');
    }
    const navItem = el('.nav-item');
    if (navItem) { S.mobileNav = false; $('#sidebar') && $('#sidebar').classList.remove('mobile-open'); $('#mobileMask') && $('#mobileMask').classList.remove('open'); }

    if (el('#navToggle')) {
      if (window.innerWidth < 768) {
        $('#sidebar').classList.toggle('mobile-open'); $('#mobileMask').classList.toggle('open');
      } else { S.collapsed = !S.collapsed; $('#sidebar').classList.toggle('collapsed'); }
      return;
    }
    if (el('#mobileMask')) { $('#sidebar').classList.remove('mobile-open'); el('#mobileMask').classList.remove('open'); return; }

    if (el('[data-go]')) { location.hash = el('[data-go]').dataset.go; return; }
    if (el('[data-demo-action]')) { demoAction(el('[data-demo-action]').dataset.demoAction); return; }
    if (el('[data-detail]')) { openDrawer(el('[data-detail]').dataset.detail); return; }
    if (el('[data-sort]')) { sortTable(el('[data-sort]').dataset.sort); return; }
    if (el('[data-device]')) { setDevice(el('[data-device]').dataset.device); return; }
    if (el('[data-add]')) { addBlock(el('[data-add]').dataset.add); return; }
    if (el('[data-layer]')) { selectBlock(Number(el('[data-layer]').dataset.layer)); return; }
    const wb = el('[data-wb]');
    if (wb) { selectBlock(Number(wb.dataset.wb)); return; }
    if (el('[data-move]')) { moveBlock(el('[data-move]').dataset.move); return; }
    if (el('[data-copy]')) { copyBlock(); return; }
    if (el('[data-del]')) { delBlock(); return; }
    if (el('.tab')) { switchTab(el('.tab')); return; }
    if (el('.pg') && !el('.pg').classList.contains('active')) { toast('演示原型仅提供第 1 页数据', 'info'); return; }

    // modal / drawer close
    if (el('[data-close-modal]')) { closeModal(); return; }
    if (el('[data-close-drawer]')) { closeDrawer(); return; }
    if (el('#modalOverlay') && !el('.modal')) { closeModal(); return; }
    if (el('#drawerHost') && el('.drawer-mask')) { closeDrawer(); return; }
  }

  function onChange(e) {
    const t = e.target;
    if (t.matches('[data-check-all]')) {
      $$('[data-check-row]').forEach(c => c.checked = t.checked); updateBulk();
    } else if (t.matches('[data-check-row]')) {
      updateBulk();
    } else if (t.matches('[data-prop]')) {
      toast('属性已更新（仅画布演示）', 'success');
    }
  }
  function onInput(e) {
    const t = e.target;
    if (t.matches('[data-table-search]')) {
      S.filters[S.route] = t.value;
      clearTimeout(t._t);
      t._t = setTimeout(() => {
        const table = t.closest('.card');
        if (table) {
          const body = table.querySelector('tbody');
          const rows = $$('tbody tr', table);
          // simple client filter: hide non-matching rows
          rows.forEach(r => r.style.display = r.innerText.toLowerCase().includes(t.value.toLowerCase()) ? '' : 'none');
          if (t.value === '') delete S.filters[S.route];
        }
      }, 200);
    }
    if (t.matches('#globalSearch')) {
      clearTimeout(t._t);
      t._t = setTimeout(() => toast(`演示搜索：「${t.value||'清空'}」`, 'info'), 400);
    }
  }
  function onKeydown(e) {
    if (e.key === 'Escape') { closeModal(); closeDrawer(); return; }
    if (e.key === 'Tab') { trapFocus(e); }
  }
  function trapFocus(e) {
    const host = $('#modalOverlay.open .modal') || $('#drawerHost.open .drawer');
    if (!host) return;
    const f = $$('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])', host).filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function updateBulk() {
    const n = $$('[data-check-row]:checked').length;
    const bar = $('#bulkBar'); if (!bar) return;
    bar.classList.toggle('show', n > 0);
    const c = $('#bulkCount'); if (c) c.textContent = n;
  }
  function sortTable(idx) {
    const th = $(`[data-sort="${idx}"]`);
    const asc = th.dataset.asc !== '1'; th.dataset.asc = asc ? '1' : '0';
    th.querySelector('.arrow').textContent = asc ? '↑' : '↓';
    const tbody = th.closest('table').querySelector('tbody');
    const rows = $$('tr', tbody);
    rows.sort((a,b) => {
      const x = a.children[idx+1].innerText, y = b.children[idx+1].innerText;
      const nx = parseFloat(x.replace(/[^\d.\-]/g,'')), ny = parseFloat(y.replace(/[^\d.\-]/g,''));
      return (!isNaN(nx)&&!isNaN(ny)) ? (asc?nx-ny:ny-nx) : (asc?x.localeCompare(y):y.localeCompare(x));
    });
    rows.forEach(r => tbody.appendChild(r));
    toast(`已按第 ${idx+1} 列${asc?'升':'降'}序排列`, 'info');
  }

  function demoAction(a) {
    if (!a) return;
    if (a.indexOf('锚点') === 0) { toast('演示锚点：' + a.replace('锚点：',''), 'info'); return; }
    if (a.indexOf('了解') === 0 || a.indexOf('预览模板') === 0) { toast('设计原型演示：' + a, 'info'); return; }
    if (a.indexOf('加入购物车') === 0) { toast('已加入购物车（演示）', 'success'); return; }
    if (a.indexOf('翻页') === 0) { toast('演示原型仅提供第 1 页数据', 'info'); return; }
    if (a.indexOf('批量删除') === 0 || a.indexOf('更多操作') === 0) { confirmModal('确认操作（演示）', '该操作仅在此隔离原型中演示，不会修改任何真实数据。确认继续？', () => toast('演示操作已执行（不影响真实数据）', 'warning')); return; }
    if (a.indexOf('新建') === 0 || a.indexOf('邀请') === 0 || a.indexOf('申请结算') === 0) { openModal('新建（演示）', formMarkup()); return; }
    if (a.indexOf('导出') === 0) { toast('演示导出已触发（无真实文件）', 'info'); return; }
    if (a.indexOf('申请权限') === 0) { toast('权限申请已记录（演示，无真实流程）', 'info'); return; }
    if (a === '清除筛选') { const s = $('[data-table-search]'); if (s) { s.value=''; s.dispatchEvent(new Event('input',{bubbles:true})); } toast('筛选已清除', 'success'); return; }
    if (a === '切换时间范围') { toast('时间范围：近 7 日（演示）', 'info'); return; }
    if (a === '打开通知中心' || a === '用户菜单') { openDrawer('通知中心 / 用户菜单<br/>演示环境 · 3 条未读通知'); return; }
    if (a === '预览站点') { toast('预览模式（演示）：画布内容为虚构数据', 'info'); return; }
    if (a === '发布（演示）') { confirmModal('发布站点（演示）', '此操作仅演示发布流程，不会写入正式发布链路。确认继续？', () => toast('演示发布成功（未写入正式系统）', 'success')); return; }
    if (a === '撤销' || a === '重做') { toast(a + '（演示操作栈）', 'info'); return; }
    if (a === '返回商户后台') { location.hash = '#/merchant/dashboard'; return; }
    if (a === '返回仪表板') { location.hash = '#/platform/dashboard'; return; }
    if (a === '购物车（演示）') { toast('购物车为空（演示）', 'info'); return; }
    toast('演示交互：' + a, 'info');
  }

  function formMarkup() {
    return `<div class="field"><label>名称 <span class="req">*</span></label><input class="input" id="fName" placeholder="请输入演示名称"/><div class="err-text" id="fErr" style="display:none">${icon('alert')}名称为必填项</div></div>
      <div class="field"><label>分类</label><select class="select" style="width:100%;height:38px"><option>数字商品</option><option>数字服务</option><option>网站模板</option></select></div>
      <div class="field"><label>描述</label><textarea class="textarea" placeholder="演示描述"></textarea></div>`;
  }
  function validateForm() {
    const v = $('#fName') ? $('#fName').value.trim() : '';
    if (!v) { $('#fErr').style.display = 'flex'; $('#fName').classList.add('err'); $('#fName').focus(); return false; }
    return true;
  }

  function openModal(title, body, onConfirm) {
    closeModal();
    const o = document.createElement('div');
    o.className = 'overlay open'; o.id = 'modalOverlay';
    o.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close-modal aria-label="关闭">${icon('close')}</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot"><button class="btn btn-secondary" data-close-modal>取消</button><button class="btn btn-primary" id="modalConfirm">确认</button></div>
    </div>`;
    document.body.appendChild(o);
    $('#modalConfirm').addEventListener('click', () => {
      if ($('#fName') && !validateForm()) return;
      closeModal(); toast('已保存（演示，未写入真实数据）', 'success');
      if (onConfirm) onConfirm();
    });
    setTimeout(() => { const f = $('.modal input, .modal button'); f && f.focus(); }, 30);
  }
  function closeModal() { const o = $('#modalOverlay'); if (o) o.remove(); }
  function confirmModal(title, msg, cb) {
    openModal(title, `<p style="font-size:13px;color:var(--gcos-text-secondary);line-height:1.7">${esc(msg)}</p>`, cb);
    const c = $('#modalConfirm'); if (c) { c.textContent = '确认执行'; c.classList.add('btn-danger'); }
  }
  function openDrawer(info) {
    closeDrawer();
    const h = document.createElement('div');
    h.className = 'drawer-host open'; h.id = 'drawerHost';
    h.innerHTML = `<div class="drawer-mask" data-close-drawer></div>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="详情">
        <div class="modal-head"><h3>详情抽屉</h3><button class="icon-btn" data-close-drawer aria-label="关闭">${icon('close')}</button></div>
        <div class="modal-body"><div class="notice notice-info">${icon('info')}<div>${info}</div></div>
          <div class="kv-list"><div class="kv"><span class="k">状态</span><span class="v"><span class="badge badge-brand">演示</span></span></div>
          <div class="kv"><span class="k">数据来源</span><span class="v">隔离环境虚构数据</span></div>
          <div class="kv"><span class="k">资金属性</span><span class="v">非真实资金</span></div></div></div>
        <div class="modal-foot"><button class="btn btn-secondary" data-close-drawer>关闭</button><button class="btn btn-primary" id="drawerAct">编辑（演示）</button></div>
      </aside>`;
    document.body.appendChild(h);
    $('#drawerAct').addEventListener('click', () => { closeDrawer(); openModal('编辑详情（演示）', formMarkup()); });
    setTimeout(() => { const b = $('.drawer .icon-btn'); b && b.focus(); }, 30);
  }
  function closeDrawer() { const h = $('#drawerHost'); if (h) h.remove(); }

  function switchTab(tab) {
    $$('.tab').forEach(t => { t.classList.toggle('active', t === tab); });
    const group = tab.parentElement.nextElementSibling;
    if (group && group.dataset.tabs) {
      $$('[data-tabpanel]', group).forEach(p => p.style.display = p.dataset.tabpanel === tab.dataset.tab ? '' : 'none');
    }
    toast('已切换 Tab：' + tab.textContent, 'info');
  }

  // ---------- W3 interactions ----------
  function setDevice(dev) {
    S.device = dev;
    const d = $('#w3Device'); if (d) { d.className = 'w3-device ' + dev; }
    $$('[data-device]').forEach(b => b.classList.toggle('active', b.dataset.device === dev));
    toast('响应式预览：' + ({desktop:'桌面 100%',tablet:'平板 768px',mobile:'手机 390px'}[dev]), 'info');
  }
  function selectBlock(i) {
    S.selected = i; S.multi = [i];
    $$('.wb').forEach((b, idx) => b.classList.toggle('sel', idx === i));
    $$('.layer').forEach((l, idx) => l.classList.toggle('active', idx === i));
    renderProps();
  }
  function renderProps() {
    const panel = $('#w3Right'); if (!panel) return;
    const i = S.selected;
    if (i === null) { panel.innerHTML = '<h4>属性面板</h4><div class="state" style="min-height:200px">' + icon('grid') + '<h3>未选中区块</h3><p>点击画布区块编辑属性。</p></div>'; return; }
    panel.innerHTML = `<h4>属性面板</h4>
      <div class="field"><label>标题</label><input class="input" value="演示区块 ${i+1}" data-prop="title"/><div class="help">修改仅在画布演示，不写入业务数据</div></div>
      <div class="field"><label>描述</label><textarea class="textarea" data-prop="desc">突出品牌主张与产品价值</textarea></div>
      <div class="field"><label>列数</label><select class="select" style="width:100%;height:38px"><option>2</option><option selected>4</option><option>3</option></select></div>
      <div class="field"><label>布局</label><select class="select" style="width:100%;height:38px"><option selected>grid</option><option>list</option></select></div>
      <h4>响应式 · ${S.device}</h4><div class="field"><label>可见性</label><span class="badge badge-success"><i class="dot"></i>显示</span></div>
      <div class="notice notice-info" style="padding:8px 10px;font-size:11px">属性仅影响本原型画布。</div>`;
  }
  function addBlock(type) {
    S.w3blocks.push(type); S.undoStack.push(['add', type]); S.selected = S.w3blocks.length - 1;
    toast('已添加区块：' + type + '（演示）', 'success');
    render();
  }
  function moveBlock(dir) {
    const i = S.selected; if (i === null) return;
    const j = dir === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= S.w3blocks.length) { toast('已到边界', 'info'); return; }
    [S.w3blocks[i], S.w3blocks[j]] = [S.w3blocks[j], S.w3blocks[i]];
    S.selected = j; S.undoStack.push(['move', i, j]);
    toast('区块已' + (dir === 'up' ? '上移' : '下移'), 'success'); render();
  }
  function copyBlock() {
    const i = S.selected; if (i === null) return;
    S.w3blocks.splice(i + 1, 0, S.w3blocks[i]); S.undoStack.push(['copy', i]);
    toast('区块已复制（演示）', 'success'); render();
  }
  function delBlock() {
    const i = S.selected; if (i === null) return;
    confirmModal('删除区块（演示）', '确认删除该演示区块？不会修改任何正式数据。', () => {
      S.undoStack.push(['del', i, S.w3blocks[i]]); S.w3blocks.splice(i, 1); S.selected = null;
      toast('区块已删除（演示）', 'warning'); render();
    });
  }

  // ---------- boot ----------
  const normHash = () => (location.hash || '#/public/home').replace(/^#/, '');
  window.addEventListener('hashchange', () => { S.route = normHash(); S.selected = null; render(); });
  bind();
  S.route = normHash();
  render();
})();
