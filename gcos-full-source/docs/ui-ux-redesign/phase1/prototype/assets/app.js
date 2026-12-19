/*
 * GCOS Phase 1 interactive prototype engine.
 * ISOLATED: no API, no DB, no localStorage, no production routes.
 * All state is in-memory, reset on reload. Hash routing only.
 */
(function () {
  'use strict';
  const D = window.GCOS_DEMO;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

  // ---------- Icons (inline SVG, stroke 1.6) ----------
  const P = {
    home:'<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    bag:'<path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V6a3 3 0 016 0v2"/>',
    store:'<path d="M4 9h16l-1-5H5l-1 5z"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>',
    box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4V7z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    truck:'<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
    coin:'<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h4a2 2 0 010 4H9"/>',
    receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
    shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    alert:'<path d="M12 4l9 16H3l9-16z"/><path d="M12 10v4M12 17h.01"/>',
    undo:'<path d="M4 9h10a5 5 0 010 10h-4"/><path d="M4 9l4-4M4 9l4 4"/>',
    scale:'<path d="M12 4v16M6 20h12M4 8h16M6 8l-3 6h6L6 8zM18 8l-3 6h6l-3-6z"/>',
    refresh:'<path d="M20 7v5h-5"/><path d="M19 12a7 7 0 10-2 5"/>',
    users:'<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 15c3 0 5 2 5 5"/>',
    grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    bell:'<path d="M18 8a6 6 0 00-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
    menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
    chevron:'<path d="m9 18 6-6-6-6"/>',
    close:'<path d="M6 6l12 12M18 6L6 18"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    download:'<path d="M12 4v11m0 0l-4-4m4 4l4-4M4 20h16"/>',
    edit:'<path d="M4 20h4l11-11-4-4L4 16v4zM14 6l4 4"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    lock:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
    monitor:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    tablet:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',
    phone:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    undo2:'<path d="M9 14L4 9l5-5"/><path d="M4 9h9a6 6 0 010 12H9"/>',
    redo2:'<path d="M15 14l5-5-5-5"/><path d="M20 9h-9a6 6 0 000 12h4"/>',
    eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    rocket:'<path d="M5 15c-1 3 0 5 0 5s2 1 5 0"/><path d="M9 15l-4-4c1-5 5-9 14-10 0 9-5 13-10 14z"/><circle cx="14" cy="10" r="2"/>',
    link:'<path d="M10 13a5 5 0 007 0l2-2a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-2 2a5 5 0 007 7l1-1"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    file:'<path d="M6 3h8l4 4v14H6V3z"/><path d="M14 3v4h4"/>',
  };
  function icon(name, cls) {
    const d = P[name] || P.grid;
    return `<svg class="ic ${cls||''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  }
  const LOGO = '<img src="./assets/logo.svg" alt="GCOS" />';

  // ---------- In-memory state ----------
  const S = {
    route: location.hash || '#/public/home',
    scope: 'platform',
    collapsed: false,
    mobileNav: false,
    device: 'desktop',
    selected: null,
    multi: [],
    tabs: {},
    filters: {},
    toasts: [],
    modal: null,
    drawer: null,
    w3blocks: ['hero','feature_grid','product_list','faq','call_to_action'],
    undoStack: [],
    redoStack: [],
  };

  // ---------- Toast ----------
  function toast(msg, kind) {
    const host = $('#toastHost');
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || 'success');
    el.innerHTML = icon(kind === 'danger' ? 'alert' : kind === 'warning' ? 'alert' : 'check') + `<span>${esc(msg)}</span>`;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(-6px)'; setTimeout(() => el.remove(), 240); }, 3200);
  }

  // ---------- Badge helpers ----------
  const B = (text, kind, dot) => `<span class="badge badge-${kind||'neutral'}">${dot?'<i class="dot"></i>':''}${esc(text)}</span>`;

  // ---------- Stat cards ----------
  function stats(list) {
    return `<div class="stat-grid">${list.map(s => `
      <div class="stat" data-go="${s.go}">
        <div class="stat-top"><span class="stat-label">${esc(s.label)}</span><span class="stat-ic ${s.tone}">${icon(s.icon)}</span></div>
        <div class="stat-value tabular">${esc(s.value)}</div>
        <div class="stat-trend">${s.up?'<span class="up">'+esc(s.trend)+'</span>':'<span class="down">'+esc(s.trend)+'</span>'}</div>
      </div>`).join('')}</div>`;
  }

  // ---------- Chart SVG (pure visual) ----------
  function lineChart(color, fill) {
    const pts = [22,28,25,38,34,48,62,80];
    const d = pts.map((v,i) => `${i===0?'M':'L'} ${30+i*52} ${200-v}`).join(' ');
    const area = d + ` L ${30+7*52} 200 L 30 200 Z`;
    return `<svg class="chart-svg" viewBox="0 0 420 210" preserveAspectRatio="none">
      <g stroke="#EEF0F5" stroke-width="1">${[40,80,120,160,200].map(y=>`<line x1="30" y1="${y}" x2="410" y2="${y}"/>`).join('')}</g>
      <path d="${area}" fill="${fill}" opacity=".5"/>
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>
      ${pts.map((v,i)=>`<circle cx="${30+i*52}" cy="${200-v}" r="3" fill="#fff" stroke="${color}" stroke-width="2"/>`).join('')}
      ${['11-10','11-11','11-12','11-13','11-14','11-15','11-16','11-17'].map((t,i)=>`<text x="${30+i*52}" y="208" font-size="9" fill="#9A9FB0" text-anchor="middle">${t}</text>`).join('')}
    </svg>`;
  }
  function barChart() {
    const vals=[60,88,72,104,96,130];
    return `<svg class="chart-svg" viewBox="0 0 420 210" preserveAspectRatio="none">
      <g stroke="#EEF0F5">${[40,80,120,160,200].map(y=>`<line x1="30" y1="${y}" x2="410" y2="${y}"/>`).join('')}</g>
      ${vals.map((v,i)=>`<rect x="${42+i*62}" y="${200-v}" width="30" height="${v}" rx="4" fill="url(#bg)"/>`).join('')}
      <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8B6CFF"/><stop offset="1" stop-color="#C7B8FF"/></linearGradient></defs>
      ${['05','06','07','08','09','10'].map((t,i)=>`<text x="${57+i*62}" y="208" font-size="9" fill="#9A9FB0" text-anchor="middle">11-${t}</text>`).join('')}
    </svg>`;
  }
  function donut() {
    const seg=[['#8B6CFF',32],['#5B3FD6',22],['#159B75',18],['#D18A24',14],['#D94B5B',14]];
    let a=-90, out='';
    seg.forEach(([c,pct])=>{const deg=pct*3.6; const r=56,cx=80,cy=80;
      const x1=cx+r*Math.cos(a*Math.PI/180),y1=cy+r*Math.sin(a*Math.PI/180);
      const b=a+deg-2; const x2=cx+r*Math.cos(b*Math.PI/180),y2=cy+r*Math.sin(b*Math.PI/180);
      out+=`<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${deg>180?1:0} 1 ${x2} ${y2} Z" fill="${c}"/>`; a+=deg;});
    return `<svg class="chart-svg" viewBox="0 0 160 160" style="height:170px">${out}<circle cx="80" cy="80" r="34" fill="#fff"/></svg>`;
  }

  // ---------- Table builder ----------
  function table(cols, rows, keyFn) {
    const f = S.filters[S.route] || '';
    const filtered = f ? rows.filter(r => Object.values(r).some(v => String(v).toLowerCase().includes(f.toLowerCase()))) : rows;
    return `<div class="toolbar">
      <div class="search">${icon('search')}<input placeholder="搜索…" value="${esc(f)}" data-table-search aria-label="搜索表格"/></div>
      <select class="select" data-table-filter aria-label="状态筛选"><option>全部状态</option><option>已发布</option><option>草稿</option><option>待审核</option></select>
      <button class="btn btn-secondary btn-sm" data-demo-action="导出演示列表">${icon('download')}导出</button>
      <div class="bulk" id="bulkBar">已选 <b id="bulkCount">0</b> 项<button class="btn btn-danger btn-sm" data-demo-action="批量删除（演示）">批量删除</button></div>
      <button class="btn btn-primary btn-sm" data-demo-action="新建（演示）">${icon('plus')}新建</button>
    </div>
    <div class="table-wrap"><table><thead><tr>
      <th style="width:38px"><input type="checkbox" data-check-all aria-label="全选"/></th>
      ${cols.map((c,i)=>`<th class="${c.sort?'sortable':''}" data-sort="${i}">${c.t}${c.sort?'<span class="arrow">↕</span>':''}</th>`).join('')}
    </tr></thead><tbody>
      ${filtered.length ? filtered.map((r,i)=>`<tr data-row="${i}" data-key="${esc(keyFn?keyFn(r):r.id||r.name)}">
        <td><input type="checkbox" data-check-row aria-label="选择行"/></td>
        ${cols.map(c=>`<td class="${c.num?'num':''}">${c.render?c.render(r):esc(r[c.k]||'')}</td>`).join('')}
      </tr>`).join('') : `<tr><td colspan="${cols.length+1}"><div class="state">${icon('search')}<h3>无匹配结果</h3><p>试试调整搜索词或筛选条件。</p><button class="btn btn-secondary btn-sm" data-demo-action="清除筛选">清除筛选</button></div></td></tr>`}
    </tbody></table></div>
    <div class="pager"><span>共 ${filtered.length} 条演示记录 · 第 1/1 页</span><div class="pages"><button class="pg active">1</button><button class="pg" data-demo-action="翻页（演示）">2</button><button class="pg" data-demo-action="翻页（演示）">›</button></div></div>`;
  }

  window.__gcos = { $, $$, esc, icon, B, stats, lineChart, barChart, donut, table, toast, S, D, LOGO };
})();
