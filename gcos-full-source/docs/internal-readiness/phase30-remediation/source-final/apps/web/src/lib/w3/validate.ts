/**
 * W3 客户端校验镜像。
 *
 * 目的：在用户输入时就能指出问题，而不是等一次 400。
 * 权威仍在服务端 apps/api/src/website/block-registry.ts —— 这里逐条对齐它的
 * 拒绝条件（类型白名单、深度、长度、URL、安全 token、真实 ID、价格注入），
 * 任何服务端拒绝都会原样展示 code + request_id，不会被前端掩盖。
 */
import {
  ALLOWED_PROP_KEYS,
  BLOCK_SCHEMAS,
  CONTAINER_TYPES,
  DANGEROUS_TEXT_RE,
  FORBIDDEN_PRICE_KEY_RE,
  MAX_BLOCKS,
  MAX_DEPTH,
  MAX_STRUCTURED_ENTRIES,
  MAX_TEXT_LEN,
  MAX_URL_LEN,
  POSITION_MAX,
  POSITION_MIN,
  POSITION_TOKEN_KEYS,
  RESPONSIVE_BREAKPOINTS,
  RESPONSIVE_TOKEN_KEYS,
  SAFE_TOKEN_RE,
  SAFE_URL_RE,
  SCHEMA_BY_TYPE,
  STYLE_TOKEN_KEYS,
  STRUCTURED_TEXT_KEYS,
  THEME_TOKEN_KEYS,
  ULID_RE,
} from './registry';
import type { BlockNode } from './types';

export type IssueLevel = 'error' | 'warn';

export interface BlockIssue {
  level: IssueLevel;
  /** 形如 blocks.2.props.href，便于定位到具体字段 */
  path: string;
  message: string;
}

const TEXT_KEYS = new Set([
  'email',
  'phone',
  'text',
  'title',
  'subtitle',
  'label',
  'caption',
  'alt',
  'category',
  'description',
  'content',
  'quote',
  'author',
]);
const LONG_TEXT_KEYS = new Set(['text', 'content']);

export function isValidUrl(value: string): boolean {
  return SAFE_URL_RE.test(value);
}
export function isSafeToken(value: string): boolean {
  return SAFE_TOKEN_RE.test(value) && !DANGEROUS_TEXT_RE.test(value);
}
export function isUlid(value: string): boolean {
  return ULID_RE.test(value);
}

/** 字段级校验，供属性面板即时提示。 */
export function checkField(kind: string, key: string, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (kind === 'url' || key === 'href' || key === 'url') {
    if (typeof value !== 'string') return '链接必须是字符串';
    if (value.length > MAX_URL_LEN) return `链接超过 ${MAX_URL_LEN} 字符`;
    if (!SAFE_URL_RE.test(value)) return '只能填写 https:// 开头的外部地址，或以 / 开头的站内路径';
    return null;
  }
  if (kind === 'product') {
    if (typeof value !== 'string' || !ULID_RE.test(value))
      return '必须选择真实商品（26 位商品 ID）';
    return null;
  }
  if (kind === 'products') {
    if (!Array.isArray(value)) return '商品列表格式不正确';
    if (value.length > MAX_STRUCTURED_ENTRIES) return `最多选择 ${MAX_STRUCTURED_ENTRIES} 个商品`;
    const bad = value.find((v) => typeof v !== 'string' || !ULID_RE.test(v));
    if (bad !== undefined) return '列表中含非真实商品 ID';
    return null;
  }
  if (kind === 'image') {
    if (typeof value !== 'string') return '素材 ID 格式不正确';
    if (value && !ULID_RE.test(value)) return '素材必须来自素材库（26 位文件 ID）';
    return null;
  }
  if (kind === 'images') {
    if (!Array.isArray(value)) return '素材列表格式不正确';
    const bad = value.find((v) => typeof v !== 'string' || !ULID_RE.test(v));
    if (bad !== undefined) return '列表中含非素材库文件 ID';
    return null;
  }
  if (kind === 'color') {
    if (typeof value !== 'string') return '颜色必须是字符串';
    if (!/^#[0-9a-fA-F]{3,8}$/.test(value)) return '颜色需为 #RRGGBB 形式';
    return null;
  }
  if (typeof value === 'string') {
    if (value.length > (LONG_TEXT_KEYS.has(key) ? MAX_TEXT_LEN : 500)) {
      return `超过 ${LONG_TEXT_KEYS.has(key) ? MAX_TEXT_LEN : 500} 字符`;
    }
    if (DANGEROUS_TEXT_RE.test(value)) return '内容含不安全的脚本或标记片段';
  }
  return null;
}

function checkStyle(value: unknown, path: string, issues: BlockIssue[]): void {
  if (typeof value === 'string') {
    if (!isSafeToken(value))
      issues.push({ level: 'error', path, message: '样式只能使用预设 token' });
    return;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    issues.push({ level: 'error', path, message: '样式必须是预设 token 或 token 对象' });
    return;
  }
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (!(STYLE_TOKEN_KEYS as readonly string[]).includes(key)) {
      issues.push({ level: 'error', path: `${path}.${key}`, message: `不支持的样式键 ${key}` });
      continue;
    }
    if (typeof val === 'boolean') continue;
    if (typeof val === 'number' && Number.isFinite(val) && val >= -100 && val <= 100) continue;
    if (typeof val !== 'string' || !isSafeToken(val)) {
      issues.push({ level: 'error', path: `${path}.${key}`, message: '样式值只能是安全 token' });
    }
  }
}

function checkResponsive(value: unknown, path: string, issues: BlockIssue[]): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    issues.push({ level: 'error', path, message: '响应式配置必须是对象' });
    return;
  }
  for (const [bp, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(RESPONSIVE_BREAKPOINTS as readonly string[]).includes(bp)) {
      issues.push({ level: 'error', path: `${path}.${bp}`, message: `未知断点 ${bp}` });
      continue;
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      issues.push({ level: 'error', path: `${path}.${bp}`, message: '断点配置必须是对象' });
      continue;
    }
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (!(RESPONSIVE_TOKEN_KEYS as readonly string[]).includes(key)) {
        issues.push({
          level: 'error',
          path: `${path}.${bp}.${key}`,
          message: `不支持的响应式键 ${key}`,
        });
        continue;
      }
      if (typeof val === 'boolean') continue;
      if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 12) continue;
      if (typeof val !== 'string' || !isSafeToken(val)) {
        issues.push({
          level: 'error',
          path: `${path}.${bp}.${key}`,
          message: '响应式值只能是安全 token',
        });
      }
    }
  }
}

/** P30-RM: client mirror of the server's bounded position contract. */
function checkPosition(value: unknown, path: string, issues: BlockIssue[]): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    issues.push({ level: 'error', path, message: '定位配置必须是对象' });
    return;
  }
  for (const [bp, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(RESPONSIVE_BREAKPOINTS as readonly string[]).includes(bp)) {
      issues.push({ level: 'error', path: `${path}.${bp}`, message: `未知定位断点 ${bp}` });
      continue;
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      issues.push({ level: 'error', path: `${path}.${bp}`, message: '断点定位配置必须是对象' });
      continue;
    }
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      const at = `${path}.${bp}.${key}`;
      if (!(POSITION_TOKEN_KEYS as readonly string[]).includes(key)) {
        issues.push({ level: 'error', path: at, message: `不支持的定位键 ${key}` });
        continue;
      }
      if (key === 'enabled') {
        if (typeof val !== 'boolean')
          issues.push({ level: 'error', path: at, message: 'enabled 必须是布尔值' });
        continue;
      }
      if (
        typeof val !== 'number' ||
        !Number.isFinite(val) ||
        val < POSITION_MIN ||
        val > POSITION_MAX
      ) {
        issues.push({
          level: 'error',
          path: at,
          message: `坐标必须是 ${POSITION_MIN}–${POSITION_MAX} 的数值`,
        });
      }
    }
  }
}

function checkStructured(key: string, value: unknown, path: string, issues: BlockIssue[]): void {
  if (!Array.isArray(value)) {
    issues.push({ level: 'error', path, message: '必须是数组' });
    return;
  }
  if (value.length > MAX_STRUCTURED_ENTRIES) {
    issues.push({ level: 'error', path, message: `最多 ${MAX_STRUCTURED_ENTRIES} 条` });
  }
  value.forEach((entry, i) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      issues.push({ level: 'error', path: `${path}[${i}]`, message: '每条必须是对象' });
      return;
    }
    const record = entry as Record<string, unknown>;
    for (const [k, v] of Object.entries(record)) {
      if (FORBIDDEN_PRICE_KEY_RE.test(k)) {
        issues.push({
          level: 'error',
          path: `${path}[${i}].${k}`,
          message: '前端不得提交价格字段',
        });
        continue;
      }
      if (key === 'links') {
        if ((k === 'url' || k === 'href') && typeof v === 'string' && v && !SAFE_URL_RE.test(v)) {
          issues.push({ level: 'error', path: `${path}[${i}].${k}`, message: '链接格式不合法' });
        }
        if (k === 'label' && typeof v === 'string' && v.length > 120) {
          issues.push({
            level: 'error',
            path: `${path}[${i}].label`,
            message: '文字最多 120 字符',
          });
        }
        continue;
      }
      if (!(STRUCTURED_TEXT_KEYS as readonly string[]).includes(k)) continue;
      if (typeof v === 'string' && DANGEROUS_TEXT_RE.test(v)) {
        issues.push({ level: 'error', path: `${path}[${i}].${k}`, message: '含不安全的脚本片段' });
      }
    }
  });
}

function checkBlock(block: BlockNode, depth: number, path: string, issues: BlockIssue[]): void {
  if (typeof block.type !== 'string' || !SCHEMA_BY_TYPE.has(block.type)) {
    issues.push({
      level: 'error',
      path: `${path}.type`,
      message: `未注册的区块类型 ${String(block.type)}`,
    });
    return;
  }
  if (depth > MAX_DEPTH) {
    issues.push({ level: 'error', path: `${path}.children`, message: `嵌套超过 ${MAX_DEPTH} 层` });
  }
  const schema = SCHEMA_BY_TYPE.get(block.type)!;
  const props = block.props ?? {};
  if (typeof props !== 'object' || Array.isArray(props)) {
    issues.push({ level: 'error', path: `${path}.props`, message: 'props 必须是对象' });
    return;
  }

  const required = new Set(schema.requiredBindings ?? []);
  if (required.size > 0) {
    for (const key of Object.keys(props)) {
      if (FORBIDDEN_PRICE_KEY_RE.test(key)) {
        issues.push({
          level: 'error',
          path: `${path}.props.${key}`,
          message: '该区块不接受前端价格',
        });
      }
    }
  }

  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === '') continue;
    const at = `${path}.props.${key}`;
    if (schema.dataBindings.includes(key)) {
      const requiredHere = required.has(key);
      if (key === 'productIds' || key === 'fileIds') {
        if (!Array.isArray(value) || value.length > MAX_STRUCTURED_ENTRIES) {
          issues.push({
            level: 'error',
            path: at,
            message: `最多 ${MAX_STRUCTURED_ENTRIES} 个引用`,
          });
        } else {
          const bad = value.find((v) => typeof v !== 'string' || !ULID_RE.test(v));
          if (bad !== undefined)
            issues.push({ level: 'error', path: at, message: '引用必须是真实 ID' });
        }
      } else if (typeof value !== 'string' || !ULID_RE.test(value)) {
        issues.push({ level: 'error', path: at, message: '引用必须是真实 ID（26 位）' });
      }
      continue;
    }
    if (key === 'style') checkStyle(value, at, issues);
    else if (key === 'responsive') checkResponsive(value, at, issues);
    else if (key === 'position') checkPosition(value, at, issues);
    else if (key === 'links' || key === 'items') checkStructured(key, value, at, issues);
    else if (key === 'href' || key === 'url') {
      if (typeof value !== 'string' || !SAFE_URL_RE.test(value)) {
        issues.push({ level: 'error', path: at, message: '链接需为 https:// 或 / 开头的站内路径' });
      }
    } else if (TEXT_KEYS.has(key)) {
      if (typeof value !== 'string') {
        issues.push({ level: 'error', path: at, message: '必须是文字' });
      } else if (DANGEROUS_TEXT_RE.test(value)) {
        issues.push({ level: 'error', path: at, message: '含不安全的脚本片段' });
      } else if (value.length > (LONG_TEXT_KEYS.has(key) ? MAX_TEXT_LEN : 500)) {
        issues.push({ level: 'error', path: at, message: '文字过长' });
      }
    } else if (key === 'columns' || key === 'count') {
      const ok =
        (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 50) ||
        (typeof value === 'string' && isSafeToken(value));
      if (!ok)
        issues.push({ level: 'error', path: at, message: '取值需为 1–50 的整数或预设 token' });
    } else if (key === 'showDivider' || key === 'visible') {
      if (typeof value !== 'boolean')
        issues.push({ level: 'error', path: at, message: '必须是布尔值' });
    } else if (!ALLOWED_PROP_KEYS.has(key)) {
      issues.push({ level: 'warn', path: at, message: '该字段不在白名单，保存时会被服务端丢弃' });
    } else if (typeof value === 'string' && !isSafeToken(value)) {
      issues.push({ level: 'error', path: at, message: '只能使用安全预设 token' });
    }
  }

  // 必填绑定缺失（例如购买按钮必须绑定真实商品）
  for (const key of required) {
    const value = props[key];
    if (value === undefined || value === null || value === '') {
      issues.push({
        level: 'error',
        path: `${path}.props.${key}`,
        message: '必须绑定真实商品后才能发布',
      });
    }
  }

  const isContainer = CONTAINER_TYPES.has(block.type);
  if (block.children !== undefined) {
    if (!isContainer) {
      if (block.children.length > 0) {
        issues.push({ level: 'error', path: `${path}.children`, message: '该区块不能包含子组件' });
      }
    } else {
      block.children.forEach((child, i) =>
        checkBlock(child, depth + 1, `${path}.children.${i}`, issues),
      );
    }
  }
}

/** 结构 + 字段校验。返回空数组表示可以提交。 */
export function validateBlocks(blocks: BlockNode[]): BlockIssue[] {
  const issues: BlockIssue[] = [];
  if (!Array.isArray(blocks)) return [{ level: 'error', path: 'blocks', message: '必须为数组' }];
  if (blocks.length > MAX_BLOCKS) {
    issues.push({ level: 'error', path: 'blocks', message: `区块数量超过 ${MAX_BLOCKS}` });
  }
  try {
    if (JSON.stringify(blocks).length > 2_000_000) {
      issues.push({ level: 'error', path: 'blocks', message: '区块数据超过 2MB' });
    }
  } catch {
    issues.push({ level: 'error', path: 'blocks', message: '区块数据无法序列化' });
  }
  blocks.forEach((block, i) => checkBlock(block, 1, `blocks.${i}`, issues));
  return issues;
}

export function validateTheme(theme: Record<string, unknown>): BlockIssue[] {
  const issues: BlockIssue[] = [];
  for (const [key, value] of Object.entries(theme ?? {})) {
    if (!(THEME_TOKEN_KEYS as readonly string[]).includes(key)) {
      issues.push({ level: 'error', path: `theme.${key}`, message: `不支持的设计变量 ${key}` });
      continue;
    }
    if (typeof value !== 'string' || !isSafeToken(value)) {
      issues.push({ level: 'error', path: `theme.${key}`, message: '设计变量只能使用安全 token' });
    }
  }
  return issues;
}

export function errorsOnly(issues: BlockIssue[]): BlockIssue[] {
  return issues.filter((i) => i.level === 'error');
}

/** 每类区块的表单定义（供属性面板按 schema 渲染）。 */
export const SCHEMA_LIST = BLOCK_SCHEMAS;
