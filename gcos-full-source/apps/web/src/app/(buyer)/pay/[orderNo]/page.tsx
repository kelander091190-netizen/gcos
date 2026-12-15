import { PayPanel } from "@/components/buyer/PayPanel";

/**
 * 公开支付页 /pay/{orderNo}。
 * 权威金额与商品名只能来自 POST /public/orders/:orderNo/query（需要订单 accessToken 凭据），
 * 该凭据当前不由此页面持有（URL 中只有 orderNo；accessToken 属于机密凭据，不入 URL），
 * 因此这里不展示任何金额/商品名，也不再硬编码任何示例金额或示例商品名。
 */
export default async function PayPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  return <PayPanel orderNo={orderNo} amount={null} currency={null} productName={null} />;
}
