import { PayPanel } from "@/components/buyer/PayPanel";

export default async function PayPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  return (
    <PayPanel
      orderNo={orderNo}
      amount="299.00"
      currency="USD"
      productName="品牌视觉设计套件"
    />
  );
}
