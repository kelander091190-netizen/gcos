import type { SimpleTablePage } from "./admin-pages";

export const customersPage: SimpleTablePage = {
  title: "客户管理",
  desc: "买家列表与下载授权。Buyer Master ID 全链绑定当前 401，需邮箱验证 + 显式 Claim + 审计。",
  breadcrumb: ["商户后台", "商业", "客户管理"],
  cap: "BUYER_IDENTITY",
  stats: [
    { label: "客户总数", value: "1,284" }, { label: "已验证", value: "962" },
    { label: "待认领", value: "23" }, { label: "复购客户", value: "318" },
  ],
  columns: ["客户", "邮箱", "订单数", "累计金额", "身份状态"],
  rows: [
    ["Lin Wei", "lin***@mail.com", "12", "$3,588.00", "已验证"],
    ["A. Tanaka", "tan***@mail.com", "4", "$316.00", "已验证"],
    ["Chen Yu", "chen***@mail.com", "8", "$1,200.00", "已验证"],
    ["S. Kim", "kim***@mail.com", "2", "$158.00", "待认领"],
  ],
  banner: "Buyer Master ID 全链绑定当前 401：需邮箱验证、显式 Claim 与账户绑定审计后解除。",
};

export const teamPage: SimpleTablePage = {
  title: "团队权限",
  desc: "成员、角色与邀请。改变 Owner、收款配置、退款审批等高风控操作需 maker-checker 与重认证。",
  breadcrumb: ["商户后台", "管理", "团队权限"],
  stats: [
    { label: "成员", value: "5" }, { label: "Owner", value: "1" },
    { label: "Finance", value: "1" }, { label: "待接受邀请", value: "1" },
  ],
  columns: ["成员", "邮箱", "角色", "状态", "最后活跃"],
  rows: [
    ["示例商户", "owner@example.invalid", "Owner", "活跃", "刚刚"],
    ["Finance Team", "finance@example.invalid", "Finance", "活跃", "2 小时前"],
    ["Design Lead", "design@example.invalid", "Admin", "活跃", "昨天"],
    ["Support", "support@example.invalid", "Staff", "活跃", "3 天前"],
  ],
};

export const notificationsPage: SimpleTablePage = {
  title: "通知中心",
  desc: "订单、退款、结算与合规通知，支持消重与已读管理。",
  breadcrumb: ["商户后台", "管理", "通知中心"],
  stats: [
    { label: "未读", value: "7" }, { label: "今日", value: "12" },
    { label: "待办", value: "3" }, { label: "已读", value: "48" },
  ],
  columns: ["通知", "类型", "时间", "状态"],
  rows: [
    ["买家 S. Kim 提交退款申请", "退款", "10 分钟前", "未读"],
    ["结算预计 11-22 到账", "结算", "2 小时前", "未读"],
    ["委托服务等待你确认范围", "履约", "昨天", "未读"],
    ["商品「字体授权包」已下架", "商品", "3 天前", "已读"],
  ],
};
