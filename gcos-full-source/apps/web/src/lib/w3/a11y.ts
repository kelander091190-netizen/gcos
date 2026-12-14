/**
 * Tab 顺序审计（PRD 7.9 键盘操作 / 18 无障碍检查）。
 *
 * 做法：在浏览器里对**真实渲染出来的预览 DOM** 扫一遍可聚焦元素，
 * 按浏览器的实际 Tab 规则（tabindex>0 先按数值升序，其余按 DOM 顺序）排出序列。
 *
 * 边界：只报告前端能判定的事实（顺序、可访问名缺失、正 tabindex、空链接），
 * 不冒充 axe / WCAG 全量审计，也不代替真实键盘走查。
 */

export interface TabStop {
  order: number;
  tag: string;
  name: string;
  href?: string;
}

export interface TabFinding {
  level: "warn" | "hint";
  message: string;
  detail?: string;
}

export interface TabAuditResult {
  stops: TabStop[];
  findings: TabFinding[];
  /** 审计到的可聚焦元素总数，用于界面上直说「扫了几个」 */
  scanned: number;
}

const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex], [role="button"], [role="link"]';

function accessibleName(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;

  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const t = labelledBy
      .split(/\s+/)
      .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (t) return t;
  }

  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 40);

  const alt = el.querySelector("img")?.getAttribute("alt")?.trim();
  if (alt) return alt;

  const title = el.getAttribute("title")?.trim();
  if (title) return title;

  const placeholder = el.getAttribute("placeholder")?.trim();
  if (placeholder) return `（占位：${placeholder}）`;

  return "";
}

function isVisible(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const cs = window.getComputedStyle(el);
  if (cs.visibility === "hidden" || cs.display === "none") return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  return true;
}

export function auditTabOrder(root: HTMLElement): TabAuditResult {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));

  const candidates = nodes.filter((el) => {
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.getAttribute("aria-disabled") === "true") return false;
    if (el.tabIndex < 0) return false;
    return isVisible(el);
  });

  // 浏览器真实顺序：正 tabindex 先（升序，同值按 DOM 顺序），然后自然顺序
  const indexed = candidates.map((el, domIndex) => ({ el, domIndex, tabIndex: el.tabIndex }));
  const positive = indexed
    .filter((x) => x.tabIndex > 0)
    .sort((a, b) => a.tabIndex - b.tabIndex || a.domIndex - b.domIndex);
  const natural = indexed.filter((x) => x.tabIndex === 0);
  const ordered = [...positive, ...natural];

  const stops: TabStop[] = ordered.map((x, i) => ({
    order: i + 1,
    tag: x.el.tagName.toLowerCase(),
    name: accessibleName(x.el),
    ...(x.el.getAttribute("href") ? { href: x.el.getAttribute("href") as string } : {}),
  }));

  const findings: TabFinding[] = [];

  const unnamed = ordered.filter((x) => accessibleName(x.el) === "");
  if (unnamed.length > 0) {
    findings.push({
      level: "warn",
      message: `${unnamed.length} 个可聚焦元素没有可读名称`,
      detail: `第一个是 <${unnamed[0].el.tagName.toLowerCase()}>；键盘/读屏用户会听到「按钮」却不知道点它做什么。补 aria-label 或可见文字。`,
    });
  }

  if (positive.length > 0) {
    findings.push({
      level: "warn",
      message: `${positive.length} 个元素用了正 tabindex（会插队）`,
      detail: "正 tabindex 会打乱自然阅读顺序，且数值相同时顺序不确定；建议改回 tabindex=0。",
    });
  }

  const deadLinks = ordered.filter((x) => {
    const href = x.el.getAttribute("href");
    return href === "#" || href === "" || href?.trim() === "#";
  });
  if (deadLinks.length > 0) {
    findings.push({
      level: "warn",
      message: `${deadLinks.length} 个链接指向空锚点（href="#"）`,
      detail: "点下去只会跳回页首，容易被当成坏链；改成真实路径或换成按钮。",
    });
  }

  if (stops.length === 0 && root.querySelectorAll("*").length > 10) {
    findings.push({
      level: "hint",
      message: "页面里没有任何可聚焦元素",
      detail: "纯展示页面可以这样，但如果页面有导航或表单，键盘用户会走不出去。",
    });
  } else if (stops.length > 40) {
    findings.push({
      level: "hint",
      message: `Tab 停靠点有 ${stops.length} 个`,
      detail: "超过 40 个时键盘用户会很难走到页脚，考虑收拢重复入口（例如商品卡只留一个链接）。",
    });
  }

  return { stops, findings, scanned: candidates.length };
}
