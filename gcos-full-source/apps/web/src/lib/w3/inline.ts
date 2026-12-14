/**
 * 画布内联文本编辑：哪些区块、哪个字段可以在画布上双击直接改。
 *
 * 只认 schema 里真实存在的 text / textarea 字段，且必须是「人看得见的文案」类字段，
 * 避免把 alt、href 这类字段做成内联编辑（那会变成误操作陷阱）。
 */
import { SCHEMA_BY_TYPE } from "./registry";

const INLINE_KEYS = new Set(["title", "text", "label", "subtitle", "caption"]);

export function inlineTextField(type: string): { key: string; label: string; multiline: boolean } | null {
  const schema = SCHEMA_BY_TYPE.get(type);
  if (!schema) return null;
  const hit = schema.fields.find(
    (f) => (f.kind === "text" || f.kind === "textarea") && INLINE_KEYS.has(f.key)
  );
  if (!hit) return null;
  return { key: hit.key, label: hit.label, multiline: hit.kind === "textarea" };
}
