import { EditorApp } from "@/components/w3/EditorApp";

export const dynamic = "force-dynamic";

/**
 * W3 编辑器。
 *
 * pageId 来自路由；真实数据由 GET /website/ → GET /website/:id/pages →
 * GET /website/pages/:pageId 拉取。后端不可达时进入「本地演示会话」，
 * 并在编辑器顶部常驻横幅说明数据来源与不可保存/发布的原因。
 */
export default async function EditorPage({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = await params;
  return <EditorApp pageIdFromRoute={pageId === "local-demo" ? undefined : pageId} />;
}
