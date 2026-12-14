import { PageHeader } from "@/components/layout/PageHeader";
import { ProductForm } from "@/components/domain/ProductForm";

export default function NewProductPage() {
  return (
    <>
      <PageHeader
        title="新建商品"
        desc="创建数字商品或委托服务。保存为草稿后可随时继续编辑，发布时生成不可变版本。"
        breadcrumb={["商户后台", "商品管理", "新建商品"]}
      />
      <ProductForm mode="new" />
    </>
  );
}
