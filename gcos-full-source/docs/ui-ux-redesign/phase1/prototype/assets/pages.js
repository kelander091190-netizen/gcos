(function () {
  'use strict';
  const g = window.__gcos;
  const { $, $$, esc, icon, B, stats, lineChart, barChart, donut, table, D, LOGO } = g;
  const S = g.S;

  const head = (title, sub, actions) => `
    <div class="crumb">GCOS / <b>${esc(title)}</b></div>
    <div class="page-head"><div><h1>${esc(title)}</h1><div class="sub">${esc(sub)}</div></div>
    <div class="page-actions">${actions||''}</div></div>`;
  const mockNotice = (text) => `<div class="notice notice-mock">${icon('info')}<div><strong>演示环境</strong> · ${esc(text||D.label)}。不连接真实资金或生产写入接口。</div></div>`;


  const IC_PLUS = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  const IC_DL = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0l-4-4m4 4l4-4M4 20h16"/></svg>';

  const PAGES = {};

  // 1. 官方网站首页
  PAGES['/public/home'] = () => {
    return `<div class="site-nav">${LOGO}<span style="font-weight:700">GCOS</span>
      <nav class="links"><a href="#/public/home">产品能力</a><a href="#/public/home" data-demo-action="锚点：解决方案">解决方案</a><a href="#/public/home" data-demo-action="锚点：模板">模板</a><a href="#/public/home" data-demo-action="锚点：定价">定价</a><a href="#/storefront/home">帮助文档</a></nav>
      <div class="right"><a class="btn btn-secondary btn-sm" href="#/merchant/dashboard">登录</a><a class="btn btn-primary btn-sm" href="#/merchant/dashboard">免费注册 ${icon('rocket')}</a></div></div>
      <section class="hero"><div>
        <div class="badge badge-brand" style="margin-bottom:18px">${icon('rocket')} Global Commerce Console</div>
        <h1>全球商业基础设施<br/><em>一套打通建站与合规结算</em></h1>
        <p>面向全球创作者与品牌的可视化建站、商品交付与资金合规平台。清晰呈现 Provider 权威状态与结算资格，让每一笔业务都可追溯。</p>
        <div style="display:flex;gap:12px"><a class="btn btn-primary" href="#/merchant/dashboard">进入商户工作台 ${icon('chevron')}</a><a class="btn btn-secondary" href="#/storefront/home">浏览示例店铺</a></div>
        <div style="display:flex;gap:24px;margin-top:26px;color:var(--gcos-text-secondary);font-size:12px"><span>✓ 可视化建站</span><span>✓ 资金状态分层</span><span>✓ 风控与权限可追溯</span></div>
      </div>
      <div class="hero-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px"><b style="font-size:13px">运营总览</b><span class="badge badge-success"><i class="dot"></i>演示数据</span></div>
        ${stats([{label:'商户',value:'328',icon:'store',tone:'brand',trend:'演示',up:true},{label:'交易',value:'2,530',icon:'bag',tone:'success',trend:'Mock',up:true}])}
        <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--gcos-text-secondary);margin-bottom:8px">交易趋势 · 近 7 日</div>${lineChart('#8B6CFF','#EBE5FF')}</div>
      </div></section>
      <div class="strip">${[['55+','注册区块类型'],['3','响应式断点'],['1','统一建站内核'],['24/7','状态可追溯']].map(x=>`<div><div class="n">${x[0]}</div><div class="l">${x[1]}</div></div>`).join('')}</div>
      <section class="pub-section"><h2>一套平台，覆盖完整商业链路</h2><div class="lead">从品牌官网到订单交付与合规结算，统一设计语言贯穿始终。</div>
        <div class="feature-grid">${D.features.map(f=>`<div class="feature"><div class="ic">${icon(f.ic)}</div><h4>${esc(f.t)}</h4><p>${esc(f.d)}</p><button class="btn btn-text btn-sm" data-demo-action="了解 ${esc(f.t)}">了解更多 →</button></div>`).join('')}</div>
      </section>
      <section class="pub-section" style="padding-top:0"><h2>从模板开始</h2><div class="lead">四类 W3 模板，均由唯一建站内核驱动。</div>
        <div class="feature-grid">${['作品集 Portfolio','数字商店 Digital Store','服务工作室 Service Studio','品牌落地页 Brand Landing'].map((t,i)=>`<div class="feature"><div class="ic">${icon(['grid','bag','users','link'][i])}</div><h4>${esc(t)}</h4><p>响应式布局，桌面 / 平板 / 手机一致体验。</p><button class="btn btn-ghost btn-sm" data-demo-action="预览模板 ${esc(t)}">预览模板</button></div>`).join('')}</div>
      </section>
      <section class="pub-section" style="padding-top:0"><div class="card" style="padding:30px;background:linear-gradient(120deg,#F2EEFF,#fff);text-align:center"><h2 style="margin-bottom:10px">准备好搭建你的全球商业站点？</h2><p style="color:var(--gcos-text-secondary);margin-bottom:18px">立即进入工作台体验完整流程。</p><a class="btn btn-primary" href="#/merchant/dashboard">进入商户工作台</a></div></section>
      <footer class="site-foot"><div class="cols"><div>${LOGO}<h5 style="margin-top:12px">GCOS</h5><p style="font-size:12px;color:#9EA1B2">Global Commerce Console<br/>全球商业基础设施平台</p></div>
        <div><h5>产品</h5><a href="#/public/home">可视化建站</a><a href="#/public/home">商品与订单</a><a href="#/public/home">合规结算</a></div>
        <div><h5>资源</h5><a href="#/storefront/home">示例店铺</a><a href="#/public/home">帮助中心</a><a href="#/public/home">API 文档</a></div>
        <div><h5>法律</h5><a href="#/public/home">隐私政策</a><a href="#/public/home">服务条款</a><a href="#/public/home">合规说明</a></div></div>
        <div class="bar">© 2026 GCOS · 本页面为设计原型演示，所有数据均为虚构，非真实运营或资金数据。</div></footer>`;
  };

  // 2. 商户经营仪表盘
  PAGES['/merchant/dashboard'] = () => {
    return `${head('经营仪表板','概览你的店铺表现与待处理事项','<button class="btn btn-secondary" data-demo-action="切换时间范围">近 7 日 ▾</button><button class="btn btn-primary" data-demo-action="新建商品（演示）">'+IC_PLUS+'新建商品</button>')}
      ${mockNotice()}
      ${stats(D.merchantStats)}
      <div class="grid-2">
        <div class="card"><div class="card-head"><h3>交易趋势</h3><span class="hint">近 7 日 · 演示</span></div><div class="card-body">${lineChart('#8B6CFF','#EBE5FF')}</div></div>
        <div class="card"><div class="card-head"><h3>访客来源</h3><span class="hint">8 个来源</span></div><div class="card-body" style="display:flex;gap:18px;align-items:center">${donut()}<div class="donut-legend">${[['直接访问','32%','#8B6CFF'],['搜索引擎','22%','#5B3FD6'],['社交媒体','18%','#159B75'],['推荐','14%','#D18A24'],['其他','14%','#D94B5B']].map(x=>`<div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${x[2]};margin-right:7px"></i>${x[0]}</span><b>${x[1]}</b></div>`).join('')}</div></div></div>
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><h3>收入结构</h3><span class="hint">近 6 日</span></div><div class="card-body">${barChart()}</div></div>
        <div class="card"><div class="card-head"><h3>待办事项</h3><a class="badge badge-warning" href="#/merchant/orders">需处理</a></div><div class="card-body"><div class="kv-list">${D.todos.map(t=>`<div class="kv"><span class="k">${icon(t.ic,'',)} ${esc(t.label)}</span><span class="v"><span class="badge badge-${t.tone}">${t.n}</span></span></div>`).join('')}</div></div></div>
      </div>
      <div class="card"><div class="card-head"><h3>最近订单</h3><a class="btn btn-text btn-sm" href="#/merchant/orders">查看全部 →</a></div>${table(
        [{t:'订单号',k:'id',sort:true},{t:'买家',k:'buyer'},{t:'金额',k:'amount',num:true},{t:'支付状态',k:'pay',render:r=>B(r.pay,r.pb,true)},{t:'履约状态',k:'status',render:r=>B(r.status,r.sb)},{t:'时间',k:'time'}],
        D.orders, r=>r.id)}</div>`;
  };

  // 3. 平台运营仪表盘
  PAGES['/platform/dashboard'] = () => {
    return `${head('运营数据仪表板','平台整体经营与合规状态 · 数据来自隔离演示环境','<button class="btn btn-secondary" data-demo-action="切换时间范围">近 7 日 ▾</button><button class="btn btn-primary" data-demo-action="导出报表（演示）">'+IC_DL+'导出报表</button>')}
      ${mockNotice('平台数据均为隔离环境虚构演示')}
      ${stats(D.platformStats)}
      <div class="grid-2">
        <div class="card"><div class="card-head"><h3>交易趋势</h3><span class="hint">近 7 日 · Mock</span></div><div class="card-body">${lineChart('#5B3FD6','#EBE5FF')}</div></div>
        <div class="card"><div class="card-head"><h3>平台收入结构</h3><span class="hint">演示</span></div><div class="card-body">${barChart()}</div></div>
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><h3>待办与风险</h3><span class="badge badge-danger"><i class="dot"></i>需关注</span></div><div class="card-body"><div class="kv-list">${D.todos.map(t=>`<div class="kv"><span class="k">${icon(t.ic)} ${esc(t.label)}</span><span class="v"><span class="badge badge-${t.tone}">${t.n}</span></span></div>`).join('')}</div></div></div>
        <div class="card"><div class="card-head"><h3>商户来源分布</h3><span class="hint">6 个行业</span></div><div class="card-body" style="display:flex;gap:18px;align-items:center">${donut()}<div style="flex:1;font-size:12px;color:var(--gcos-text-secondary)"><p style="margin-bottom:8px">设计服务 32% · 数字内容 22%</p><p style="margin-bottom:8px">教育培训 18% · 技术咨询 14%</p><p>其他 14%</p><div class="notice notice-info" style="margin:12px 0 0;padding:8px 10px">数据来源：隔离环境虚构演示</div></div></div></div>
      </div>
      <div class="card"><div class="card-head"><h3>最近注册商户</h3><a class="btn btn-text btn-sm" href="#/platform/merchants">查看全部 →</a></div>${table(
        [{t:'商户',k:'name',sort:true},{t:'负责人',k:'owner'},{t:'KYC',k:'kyc',render:r=>B(r.kyc,r.kb,true)},{t:'店铺数',k:'stores'},{t:'演示 GMV',k:'gmv',num:true},{t:'状态',k:'status',render:r=>B(r.status,r.sb)}],
        D.merchants, r=>r.id)}</div>`;
  };

  // 4. 商户商品管理
  PAGES['/merchant/products'] = () => {
    return `${head('商品管理','管理数字商品、服务与模板的发布状态','<button class="btn btn-secondary" data-demo-action="分类管理（演示）">分类管理</button><button class="btn btn-primary" data-demo-action="新建商品（演示）">'+IC_PLUS+'新建商品</button>')}
      ${mockNotice()}
      <div class="card">${table(
        [{t:'SKU',k:'id',sort:true},{t:'商品名称',k:'name',sort:true,render:r=>`<span class="cell-main">${esc(r.name)}</span><div class="cell-sub">${esc(r.cat)}</div>`},{t:'分类',k:'cat'},{t:'价格',k:'price',num:true},{t:'状态',k:'status',render:r=>B(r.status,r.badge,true)},{t:'操作',k:'id',render:r=>`<button class="btn btn-text btn-sm" data-detail="${esc(r.name)}|${esc(r.id)}|${esc(r.price)}">编辑</button><button class="btn btn-text btn-sm" data-demo-action="更多操作：${esc(r.name)}">更多</button>`}],
        D.products, r=>r.id)}</div>`;
  };

  // 5. 商户订单管理
  PAGES['/merchant/orders'] = () => {
    return `${head('订单管理','查看订单、支付状态与履约进度','<button class="btn btn-secondary" data-demo-action="导出订单（演示）">'+IC_DL+'导出</button>')}
      ${mockNotice('支付状态为 Mock 演示，不代表真实资金')}
      <div class="card">${table(
        [{t:'订单号',k:'id',sort:true},{t:'买家',k:'buyer'},{t:'金额',k:'amount',num:true},{t:'支付状态',k:'pay',render:r=>B(r.pay,r.pb,true)},{t:'履约状态',k:'status',render:r=>B(r.status,r.sb)},{t:'时间',k:'time',sort:true},{t:'操作',k:'id',render:r=>`<button class="btn btn-text btn-sm" data-detail="${esc(r.id)}|${esc(r.buyer)}|${esc(r.amount)}">详情</button>`}],
        D.orders, r=>r.id)}</div>`;
  };

  // 6. 商户资金与结算
  PAGES['/merchant/funds'] = () => {
    return `${head('资金与结算','Provider 权威状态 / GCOS 结算资格 / 展示信息 三层分列','<button class="btn btn-primary" data-demo-action="申请结算（演示）">申请结算</button>')}
      ${mockNotice('本页不含真实资金；所有金额均为虚构演示')}
      <div class="notice notice-info">${icon('info')}<div><strong>状态分层说明：</strong>「Provider 状态」由支付通道权威返回；「结算资格」由 GCOS 业务规则判定；两者不互相替代。</div></div>
      ${stats([
        {label:'演示 GMV',value:'¥242,198',icon:'coin',tone:'brand',trend:'虚构数据',up:true},
        {label:'可结算（演示）',value:'¥86,420',icon:'check',tone:'success',trend:'资格判定',up:true},
        {label:'观察期',value:'¥12,380',icon:'shield',tone:'warning',trend:'不满足结算资格',up:false},
        {label:'退款中',value:'¥199.00',icon:'undo',tone:'danger',trend:'1 笔',up:false},
      ])}
      <div class="card" style="margin-bottom:20px"><div class="card-head"><h3>资金状态分层</h3><span class="hint">三层不可混淆</span></div><div class="card-body"><div class="grid-3" style="margin:0">
        <div class="feature" style="border-left:3px solid var(--gcos-info)"><h4>Provider 权威状态</h4><p>SUCCEEDED / REFUNDED / PENDING 由通道返回，GCOS 不改写。</p><div style="margin-top:10px">${B('SUCCEEDED','success',true)}</div></div>
        <div class="feature" style="border-left:3px solid var(--gcos-success)"><h4>GCOS 结算资格</h4><p>依据平台规则与观察期判定，独立于支付成功状态。</p><div style="margin-top:10px">${B('可结算','success',true)}</div></div>
        <div class="feature" style="border-left:3px solid var(--gcos-warning)"><h4>展示信息</h4><p>仅用于界面呈现，不作为结算或资金依据。</p><div style="margin-top:10px">${B('演示展示','brand')}</div></div>
      </div></div></div>
      <div class="card"><div class="card-head"><h3>资金流水</h3><span class="hint">Mock / 虚构</span></div>${table(
        [{t:'流水号',k:'id',sort:true},{t:'类型',k:'type'},{t:'金额',k:'amount',num:true},{t:'Provider',k:'provider'},{t:'Provider 状态',k:'pstate',render:r=>B(r.pstate,r.sb,true)},{t:'结算资格',k:'settle',render:r=>B(r.settle,r.sb)},{t:'时间',k:'time'}],
        D.ledger, r=>r.id)}</div>`;
  };

  // 7. 平台商户管理
  PAGES['/platform/merchants'] = () => {
    return `${head('商户管理','审核入驻、查看商户状态与 KYC 进度','<button class="btn btn-secondary" data-demo-action="导出商户（演示）">'+IC_DL+'导出</button><button class="btn btn-primary" data-demo-action="邀请商户（演示）">'+IC_PLUS+'邀请商户</button>')}
      ${mockNotice()}
      <div class="card">${table(
        [{t:'商户 ID',k:'id',sort:true},{t:'商户名称',k:'name',sort:true,render:r=>`<span class="cell-main">${esc(r.name)}</span><div class="cell-sub">负责人 ${esc(r.owner)}</div>`},{t:'KYC',k:'kyc',render:r=>B(r.kyc,r.kb,true)},{t:'店铺数',k:'stores'},{t:'演示 GMV',k:'gmv',num:true},{t:'状态',k:'status',render:r=>B(r.status,r.sb)},{t:'操作',k:'id',render:r=>`<button class="btn btn-text btn-sm" data-detail="${esc(r.name)}|${esc(r.id)}|${esc(r.kyc)}">复核</button>`}],
        D.merchants, r=>r.id)}</div>`;
  };

  // 8. 平台 Ledger / 资金观察
  PAGES['/platform/ledger'] = () => {
    return `${head('Ledger / 资金观察','全局资金流水与对账观察 · 严格区分三层状态','<button class="btn btn-secondary" data-demo-action="导出对账（演示）">'+IC_DL+'导出对账</button>')}
      ${mockNotice('全部流水为虚构演示，非真实资金')}
      ${stats([
        {label:'演示交易',value:'2,530',icon:'bag',tone:'brand',trend:'Mock',up:true},
        {label:'SUCCEEDED',value:'2,481',icon:'check',tone:'success',trend:'Provider',up:true},
        {label:'退款 / 调整',value:'12',icon:'undo',tone:'danger',trend:'需关注',up:false},
        {label:'对账差异',value:'0',icon:'refresh',tone:'success',trend:'演示环境',up:true},
      ])}
      <div class="card"><div class="card-head"><h3>资金流水</h3><span class="hint">Provider 状态 / 结算资格分列</span></div>${table(
        [{t:'流水号',k:'id',sort:true},{t:'类型',k:'type'},{t:'商户',k:'merchant'},{t:'金额',k:'amount',num:true},{t:'Provider',k:'provider'},{t:'Provider 状态',k:'pstate',render:r=>B(r.pstate,r.sb,true)},{t:'结算资格',k:'settle',render:r=>B(r.settle,r.sb)},{t:'时间',k:'time'}],
        D.ledger, r=>r.id)}</div>`;
  };

  // 9. 买家公开店铺首页
  PAGES['/storefront/home'] = () => {
    return `<div class="site-nav">${LOGO}<b>墨白工作室</b><nav class="links"><a href="#/storefront/home" data-demo-action="锚点：全部商品">全部商品</a><a href="#/storefront/home" data-demo-action="锚点：精选作品">精选作品</a><a href="#/storefront/home" data-demo-action="锚点：服务">服务</a><a href="#/storefront/home" data-demo-action="锚点：关于">关于</a></nav>
      <div class="right"><span class="badge badge-mock">演示店铺</span><button class="btn btn-secondary btn-sm" data-demo-action="购物车（演示）">${icon('bag')} 购物车 0</button></div></div>
      <div class="hero" style="padding-top:54px;padding-bottom:34px"><div><span class="badge badge-brand">创作者品牌店</span><h1 style="font-size:38px;margin-top:14px">墨白工作室<br/><em>设计与数字商品</em></h1><p>精选模板、数字商品与咨询服务。本页所有商品、价格与图片均为演示占位，非真实交易。</p><a class="btn btn-primary" href="#/storefront/home" data-demo-action="浏览全部商品">浏览全部商品</a></div>
      <div class="hero-panel"><div class="feature-grid" style="grid-template-columns:1fr 1fr">${[0,1,2,3].map(i=>`<div class="feature" style="padding:14px"><div class="skel" style="height:96px;margin-bottom:10px"></div><div class="skel skel-row" style="width:80%"></div><div class="skel skel-row" style="width:50%"></div></div>`).join('')}</div><div style="text-align:center;font-size:11px;color:var(--gcos-text-tertiary);margin-top:10px">演示占位 · 非真实数据</div></div></div>
      <section class="pub-section" style="padding-top:10px"><h2>全部商品</h2><div class="lead">虚构演示商品，不展示真实价格与库存。</div>
      <div class="feature-grid">${D.products.slice(0,4).map(p=>`<div class="feature"><div class="skel" style="height:120px;margin-bottom:12px"></div><h4>${esc(p.name)}</h4><p>${esc(p.cat)} · 演示占位</p><div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><span class="tabular" style="color:var(--gcos-text-tertiary);font-size:12px">价格演示</span><button class="btn btn-primary btn-sm" data-demo-action="加入购物车（演示）：${esc(p.name)}">加入购物车</button></div></div>`).join('')}</div></section>
      <section class="pub-section" style="padding-top:0"><h2>精选作品</h2><div class="feature-grid">${[0,1,2,3].map(i=>`<div class="feature"><div class="skel" style="height:140px"></div><p style="margin-top:10px">演示作品 · 非真实图片</p></div>`).join('')}</div></section>
      <div class="site-foot"><div class="cols"><div>${LOGO}<h5 style="margin-top:12px">墨白工作室</h5><p style="font-size:12px;color:#9EA1B2">演示店铺 · 虚构内容</p></div><div><h5>导航</h5><a href="#/storefront/home">全部商品</a><a href="#/storefront/home">精选作品</a></div><div><h5>帮助</h5><a href="#/storefront/home">配送与交付</a><a href="#/storefront/home">退款政策</a></div><div><h5>技术支持</h5><p style="font-size:12px;color:#9EA1B2">由 GCOS 提供技术支持</p></div></div><div class="bar">© 2026 墨白工作室（虚构） · 由 GCOS 提供技术支持</div></div>`;
  };

  // 10. W3 可视化建站器
  PAGES['/w3'] = () => {
    const blockLabel = { hero:'Hero 主视觉',feature_grid:'特性网格',product_list:'商品列表',faq:'常见问题',call_to_action:'行动号召',text:'文本',image:'图片',heading:'标题' };
    const propVal = (i) => ['数字商品商店','突出品牌主张与产品价值','4','grid'][i%4];
    return `<div class="w3"><div class="w3-toolbar">
      <button class="icon-btn" data-demo-action="返回商户后台" title="返回">←</button>
      <span class="title">店铺装修 · W3</span><span class="badge badge-brand">唯一内核</span>
      <div class="seg"><button data-device="desktop" class="${S.device==='desktop'?'active':''}">${icon('monitor')} 桌面</button><button data-device="tablet" class="${S.device==='tablet'?'active':''}">${icon('tablet')} 平板</button><button data-device="mobile" class="${S.device==='mobile'?'active':''}">${icon('phone')} 手机</button></div>
      <div class="spacer"></div>
      <button class="icon-btn" data-demo-action="撤销" title="撤销">${icon('undo2')}</button>
      <button class="icon-btn" data-demo-action="重做" title="重做">${icon('redo2')}</button>
      <button class="btn btn-secondary btn-sm" data-demo-action="预览站点">${icon('eye')} 预览</button>
      <button class="btn btn-primary btn-sm" data-demo-action="发布（演示）">发布</button>
    </div>
    <div class="w3-body">
      <aside class="w3-panel" id="w3Left"><h4>组件面板</h4><div class="palette">${Object.keys(blockLabel).map(k=>`<button data-add="${k}">${icon(['grid','box','bag','shield','link','file','grid','heading'][Object.keys(blockLabel).indexOf(k)]||'grid')}${esc(blockLabel[k])}</button>`).join('')}</div>
        <h4>页面树</h4><div id="layerList">${S.w3blocks.map((b,i)=>`<div class="layer ${S.selected===i?'active':''}" data-layer="${i}">${icon('grip' in {}?'grid':'box')} ${esc(blockLabel[b]||b)}</div>`).join('')}</div>
        <div class="notice notice-info" style="margin-top:16px;padding:8px 10px;font-size:11px">点击组件添加到画布；点击画布区块选中并编辑右侧属性。</div>
      </aside>
      <div class="w3-canvas"><div class="w3-device ${S.device}" id="w3Device">
        ${S.w3blocks.map((b,i)=>`<div class="wb ${S.selected===i?'sel':''}" data-wb="${i}" tabindex="0" aria-label="区块 ${esc(blockLabel[b]||b)}">
          ${b==='hero'?`<div style="text-align:center;padding:26px 10px"><h2 style="font-size:26px">${esc(propVal(i))}</h2><p style="color:var(--gcos-text-secondary);margin:8px 0 14px">演示占位 · 非真实数据</p><button class="btn btn-primary">立即浏览</button></div>`:''}
          ${b==='feature_grid'?`<div class="feature-grid">${[0,1,2,3].map(j=>`<div class="feature"><div class="ic">${icon(D.features[j].ic)}</div><h4>${esc(D.features[j].t)}</h4><p>${esc(D.features[j].d)}</p></div>`).join('')}</div>`:''}
          ${b==='product_list'?`<div style="font-weight:700;margin-bottom:10px">示例商品</div><div class="feature-grid">${[0,1,2,3].map(j=>`<div class="feature"><div class="skel" style="height:90px"></div><div class="skel skel-row" style="width:70%;margin-top:10px"></div></div>`).join('')}</div>`:''}
          ${b==='faq'?`<div style="font-weight:700;margin-bottom:10px">常见问题</div>${D.faq.map(f=>`<details style="padding:10px 0;border-bottom:1px solid var(--gcos-border)"><summary style="cursor:pointer;font-weight:600">${esc(f.q)}</summary><p style="font-size:12px;color:var(--gcos-text-secondary);margin-top:6px">${esc(f.a)}</p></details>`).join('')}`:''}
          ${b==='call_to_action'?`<div style="text-align:center;padding:14px"><h3 style="margin-bottom:10px">立即搭建你的站点</h3><button class="btn btn-primary">了解更多</button></div>`:''}
          ${b==='text'?'<p>演示文本内容 · 可在右侧属性面板编辑</p>':''}
          ${b==='heading'?'<h3>演示标题</h3>':''}
          ${b==='image'?'<div class="skel" style="height:140px"></div>':''}
          <div class="wb-tools"><button data-move="up" title="上移">↑</button><button data-move="down" title="下移">↓</button><button data-copy title="复制">⧉</button><button data-del title="删除">✕</button></div>
        </div>`).join('')}
      </div></div>
      <aside class="w3-panel right" id="w3Right"><h4>属性面板</h4>
        ${S.selected===null?`<div class="state" style="min-height:200px;padding:30px 10px">${icon('grid')}<h3>未选中区块</h3><p>点击画布中的区块以编辑属性。</p></div>`:`
          <div class="field"><label>标题</label><input class="input" value="${esc(propVal(S.selected))}" data-prop="title"/><div class="help">修改后画布即时更新（演示）</div></div>
          <div class="field"><label>描述</label><textarea class="textarea" data-prop="desc">突出品牌主张与产品价值</textarea></div>
          <div class="field"><label>列数</label><select class="select" style="width:100%;height:38px" data-prop="cols"><option>2</option><option selected>4</option><option>3</option></select></div>
          <div class="field"><label>布局</label><select class="select" style="width:100%;height:38px" data-prop="layout"><option selected>grid</option><option>list</option></select></div>
          <h4>响应式 · ${S.device}</h4>
          <div class="field"><label>可见性</label><span class="badge badge-success"><i class="dot"></i>显示</span></div>
          <div class="field"><label>对齐</label><div class="seg"><button class="active">左</button><button>中</button><button>右</button></div></div>`}
        <div class="notice notice-info" style="margin-top:14px;padding:8px 10px;font-size:11px">属性仅影响本原型画布，不写入正式业务数据。</div>
      </aside>
    </div></div>`;
  };


  // Permission denied demo (platform:role:manage)
  PAGES['/platform/roles'] = () => {
    return `${head('用户与角色','平台管理员与角色权限配置','<button class="btn btn-secondary" data-demo-action="返回仪表板">返回仪表板</button>')}
      ${mockNotice()}
      <div class="card"><div class="state danger">
        <div class="ic">${icon('lock')}</div>
        <h3>无权限访问</h3>
        <p>当前平台角色缺少访问该模块所需的权限。</p>
        <code>platform:role:manage</code>
        <p style="margin-top:6px">服务端已执行真实权限拒绝；此处如实展示拒绝状态，不隐藏、不伪装为正常空页。</p>
        <div style="display:flex;gap:10px;margin-top:8px"><a class="btn btn-primary" href="#/platform/dashboard">返回平台仪表板</a><button class="btn btn-secondary" data-demo-action="申请权限（演示）">申请权限</button></div>
      </div></div>`;
  };

  window.__gcosPages = PAGES;
})();
