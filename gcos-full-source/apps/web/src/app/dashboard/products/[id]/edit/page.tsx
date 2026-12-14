import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/PageHeader";
import { ProductForm } from "@/components/domain/ProductForm";
import { products } from "@/lib/mock-data";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = products.find((x) => x.id === id);
  if (!p) notFound();

  return (
    <>
      <PageHeader
        title={`编辑 · ${p.name}`}
        desc="修改仅作用于草稿。已发布版本的快照不会被改变，历史订单继续引用其下单时版本。"
        breadcrumb={["商户后台", "商品管理", p.id, "编辑"]}
      />
      <ProductForm
        mode="edit"
        initial={{
          id: p.id,
          name: p.name,
          type: p.type === "委托服务" ? "service" : "digital",
          price: p.price.replace(/,/g, ""),
          currency: p.currency,
          summary: "面向品牌与独立工作室的完整视觉交付，含源文件与授权说明。",
          status: p.status === "已发布" ? "published" : p.status === "草稿" ? "draft" : "archived",
        }}
      />
    </>
  );
}
