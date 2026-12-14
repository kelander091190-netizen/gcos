import { redirect } from "next/navigation";

/** 页面管理已内置在编辑器左侧「页面」面板，此路由保留以兼容旧链接。 */
export default async function PagesRedirect({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = await params;
  redirect(`/dashboard/website/editor/${pageId}`);
}
