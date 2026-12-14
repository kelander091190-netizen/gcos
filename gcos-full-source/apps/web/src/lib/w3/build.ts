/**
 * 从 registry 默认值创建区块。
 *
 * 唯一的创建入口：任何 "新增组件" 都必须经过这里，保证
 *  - type 必须在 54 个已注册类型内；
 *  - props 完全来自 registry 的 defaults（不夹带自造字段）；
 *  - 容器类型带空 children；
 *  - 版本号 v 与 schema.version 一致。
 */
import { SCHEMA_BY_TYPE } from "./registry";
import { uid } from "./tree";
import type { BlockNode } from "./types";

export function buildBlock(type: string): BlockNode | null {
  const schema = SCHEMA_BY_TYPE.get(type);
  if (!schema) return null;
  const props = JSON.parse(JSON.stringify(schema.defaults ?? {})) as Record<string, unknown>;
  const node: BlockNode = { id: uid(), type, v: schema.version, props };
  if (schema.container) node.children = [];
  // v 与后端 schema 版本保持一致（registry 里 version 字段即区块 schema 版本）
  node.v = schema.version;
  return node;
}

/** 深拷贝并清空内容（用于「清空区块内容」而不是删除区块）。 */
export function resetBlockProps(node: BlockNode): BlockNode {
  const schema = SCHEMA_BY_TYPE.get(node.type);
  if (!schema) return node;
  return { ...node, props: JSON.parse(JSON.stringify(schema.defaults ?? {})) };
}
