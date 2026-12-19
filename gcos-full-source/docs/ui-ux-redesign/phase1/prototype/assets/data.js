/*
 * GCOS Phase 1 prototype — FICTIONAL DEMO DATA ONLY.
 * These values are invented for visual review. They are NOT real business data,
 * NOT real funds, NOT connected to any API/DB/provider/write path. No localStorage.
 */
window.GCOS_DEMO = {
  label: '演示数据 · 虚构 · 非真实资金',

  // Shell navigation: merchant / platform
  nav: {
    merchant: [
      ['经营概览', [['经营仪表板','#/merchant/dashboard']]],
      ['店铺管理', [['店铺设置','#/merchant/products'],['店铺装修 W3','#/w3'],['域名管理','#/merchant/products']]],
      ['商品管理', [['商品列表','#/merchant/products'],['分类管理','#/merchant/products']]],
      ['订单与交付', [['订单列表','#/merchant/orders'],['服务履约','#/merchant/orders'],['退款管理','#/merchant/funds']]],
      ['资金与结算', [['资金与结算','#/merchant/funds']]],
      ['客户与风控', [['客户管理','#/merchant/orders'],['争议处理','#/merchant/orders']]],
      ['运营支持', [['报表','#/merchant/dashboard'],['客服工单','#/merchant/orders']]],
      ['基础设置', [['账号与安全','#/merchant/products']]],
    ],
    platform: [
      ['平台概览', [['运营仪表板','#/platform/dashboard']]],
      ['平台治理', [['商户管理','#/platform/merchants'],['店铺管理','#/platform/merchants'],['商品管理','#/platform/merchants'],['用户与角色（受限）','#/platform/roles']]],
      ['交易与合规', [['订单查询','#/platform/ledger'],['退款审核','#/platform/ledger'],['账务查询','#/platform/ledger'],['风险提示','#/platform/ledger']]],
      ['财务观察', [['Ledger / 资金观察','#/platform/ledger']]],
      ['身份与争议', [['身份复核','#/platform/merchants'],['争议处理','#/platform/merchants']]],
      ['运营支持', [['运营报表','#/platform/dashboard'],['客服工单','#/platform/merchants']]],
      ['系统设置', [['系统 / 参数','#/platform/ledger']]],
    ],
  },

  merchantStats: [
    { label:'本月订单', value:'1,284', icon:'bag', tone:'brand', trend:'↑ 12.5% 较上月', up:true, go:'#/merchant/orders' },
    { label:'演示 GMV', value:'¥242,198', icon:'coin', tone:'success', trend:'↑ 8.2% 较上月', up:true, go:'#/merchant/funds' },
    { label:'待履约订单', value:'14', icon:'truck', tone:'warning', trend:'需在 48h 内处理', up:false, go:'#/merchant/orders' },
    { label:'退款待处理', value:'3', icon:'undo', tone:'danger', trend:'低于阈值 5', up:true, go:'#/merchant/funds' },
  ],
  platformStats: [
    { label:'商户总数', value:'328', icon:'store', tone:'brand', trend:'↑ 12 本月新增', up:true, go:'#/platform/merchants' },
    { label:'正常商户', value:'301', icon:'check', tone:'success', trend:'占比 91.8%', up:true, go:'#/platform/merchants' },
    { label:'待审核 KYC', value:'9', icon:'shield', tone:'warning', trend:'需人工复核', up:false, go:'#/platform/merchants' },
    { label:'Mock 支付成功', value:'2,530', icon:'coin', tone:'brand', trend:'隔离环境演示', up:true, go:'#/platform/ledger' },
    { label:'结算申请', value:'6', icon:'receipt', tone:'brand', trend:'2 笔待审', up:false, go:'#/platform/ledger' },
    { label:'风险提示', value:'4', icon:'alert', tone:'danger', trend:'需关注', up:false, go:'#/platform/ledger' },
    { label:'争议cases', value:'2', icon:'scale', tone:'warning', trend:'处理中', up:false, go:'#/platform/ledger' },
    { label:'对账差异', value:'0', icon:'refresh', tone:'success', trend:'演示环境无差异', up:true, go:'#/platform/ledger' },
  ],

  products: [
    { id:'SKU-1024', name:'品牌视觉模板包', cat:'设计素材', price:'¥299.00', status:'已发布', badge:'success' },
    { id:'SKU-1025', name:'电商运营手册 PDF', cat:'电子文档', price:'¥128.00', status:'已发布', badge:'success' },
    { id:'SKU-1026', name:'1v1 商业咨询（1h）', cat:'数字服务', price:'¥899.00', status:'草稿', badge:'neutral' },
    { id:'SKU-1027', name:'创作者作品集模板', cat:'网站模板', price:'¥199.00', status:'审核中', badge:'brand' },
    { id:'SKU-1028', name:'AI 工作流课程', cat:'在线课程', price:'¥499.00', status:'已下架', badge:'warning' },
    { id:'SKU-1029', name:'社媒内容日历', cat:'设计素材', price:'¥79.00', status:'已发布', badge:'success' },
    { id:'SKU-1030', name:'品牌 Logo 定制', cat:'数字服务', price:'¥1,299.00', status:'草稿', badge:'neutral' },
    { id:'SKU-1031', name:'财务模型表格', cat:'电子文档', price:'¥159.00', status:'已发布', badge:'success' },
  ],
  orders: [
    { id:'GC20260001', buyer:'林小满', amount:'¥299.00', pay:'Mock 支付成功', pb:'success', status:'待履约', sb:'warning', time:'11-17 09:33' },
    { id:'GC20260002', buyer:'Alex Chen', amount:'¥899.00', pay:'Mock 支付成功', pb:'success', status:'已交付', sb:'info', time:'11-16 09:30' },
    { id:'GC20260003', buyer:'王小明', amount:'¥128.00', pay:'Mock 支付成功', pb:'success', status:'已交付', sb:'info', time:'11-15 09:30' },
    { id:'GC20260004', buyer:'Emily Wang', amount:'¥199.00', pay:'待支付', pb:'warning', status:'已取消', sb:'neutral', time:'11-14 09:30' },
    { id:'GC20260005', buyer:'赵一', amount:'¥499.00', pay:'Mock 支付成功', pb:'success', status:'退款中', sb:'danger', time:'11-13 09:30' },
    { id:'GC20260006', buyer:'田中 Y', amount:'¥79.00', pay:'Mock 支付成功', pb:'success', status:'已交付', sb:'info', time:'11-12 09:30' },
  ],
  merchants: [
    { id:'M-1001', name:'墨白工作室', owner:'林墨', kyc:'已通过', kb:'success', stores:'2', gmv:'¥86,420', status:'正常', sb:'success' },
    { id:'M-1002', name:'松风文化', owner:'陈松', kyc:'待审核', kb:'warning', stores:'1', gmv:'¥32,180', status:'正常', sb:'success' },
    { id:'M-1003', name:'青柠设计', owner:'周青', kyc:'已通过', kb:'success', stores:'3', gmv:'¥54,900', status:'暂停', sb:'danger' },
    { id:'M-1004', name:'拾光影像', owner:'吴拾', kyc:'补充材料', kb:'danger', stores:'1', gmv:'¥8,760', status:'正常', sb:'success' },
    { id:'M-1005', name:'北岸科技', owner:'郑北', kyc:'已通过', kb:'success', stores:'2', gmv:'¥71,200', status:'正常', sb:'success' },
    { id:'M-1006', name:'南山手作', owner:'黄南', kyc:'待审核', kb:'warning', stores:'1', gmv:'¥4,320', status:'正常', sb:'success' },
  ],
  ledger: [
    { id:'TXN-90001', type:'Payment / Mock', merchant:'墨白工作室', amount:'¥299.00', provider:'Mock', pstate:'SUCCEEDED', settle:'可结算', sb:'success', time:'11-17 09:33' },
    { id:'TXN-90002', type:'Refund / Mock', merchant:'青柠设计', amount:'¥199.00', provider:'Mock', pstate:'REFUNDED', settle:'已退款', sb:'danger', time:'11-16 14:02' },
    { id:'TXN-90003', type:'Payment / Mock', merchant:'松风文化', amount:'¥899.00', provider:'Mock', pstate:'SUCCEEDED', settle:'可结算', sb:'success', time:'11-16 09:30' },
    { id:'TXN-90004', type:'Payout', merchant:'北岸科技', amount:'¥3,200.00', provider:'—', pstate:'PENDING', settle:'处理中', sb:'warning', time:'11-15 16:00' },
    { id:'TXN-90005', type:'Payment / Mock', merchant:'拾光影像', amount:'¥79.00', provider:'Mock', pstate:'SUCCEEDED', settle:'观察期', sb:'brand', time:'11-15 09:30' },
    { id:'TXN-90006', type:'Adjustment', merchant:'墨白工作室', amount:'-¥20.00', provider:'—', pstate:'ADJUSTED', settle:'已入账', sb:'info', time:'11-14 11:20' },
  ],
  todos: [
    { ic:'shield', label:'KYC 入驻审核', n:'2', tone:'warning' },
    { ic:'receipt', label:'结算申请待审', n:'2', tone:'brand' },
    { ic:'alert', label:'风险订单处置', n:'3', tone:'danger' },
    { ic:'scale', label:'争议与拒付', n:'1', tone:'warning' },
  ],
  faq: [
    { q:'如何开始搭建我的站点？', a:'选择模板后进入编辑器，按区块添加内容并发布即可。' },
    { q:'演示站点的数据是真实的吗？', a:'不是。本页所有数据均为演示占位，不对应真实商品、价格或交易。' },
    { q:'支持哪些类型的商品？', a:'数字商品、服务套餐与作品集内容均可通过区块组合呈现。' },
  ],
  features: [
    { ic:'grid', t:'可视化建站', d:'拖拽区块，实时预览，一套内核覆盖桌面与移动端。' },
    { ic:'bag', t:'商品与订单', d:'数字商品、服务套餐、订单与交付统一管理。' },
    { ic:'shield', t:'身份与合规', d:'分级身份核验与风控状态清晰可追溯。' },
    { ic:'coin', t:'合规结算', d:'Provider 权威状态与结算资格分层呈现，不混淆。' },
  ],
};
