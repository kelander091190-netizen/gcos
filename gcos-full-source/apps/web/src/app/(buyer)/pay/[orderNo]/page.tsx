import { headers } from "next/headers";
import { PayPanel } from "@/components/buyer/PayPanel";
import { buyerCopyFor, resolveBuyerLocale } from "../../buyer-localization";

/**
 * 公开支付页 /pay/{orderNo}。
 * 权威金额与商品名只能来自 POST /public/orders/:orderNo/query（需要订单 accessToken 凭据），
 * 该凭据当前不由此页面持有（URL 中只有 orderNo；accessToken 属于机密凭据，不入 URL），
 * 因此这里不展示任何金额/商品名，也不再硬编码任何示例金额或示例商品名。
 */
export default async function PayPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  // BUY-010: request-header locale resolved through the shared buyer helper.
  const locale = resolveBuyerLocale((await headers()).get("accept-language"));
  return (
    <>
      <p className="mx-auto mb-3 max-w-md px-5 text-[11px] text-slate-500" data-testid="pay-locale-note">
        {buyerCopyFor(locale).payment} · {locale}
      </p>
      <PayPanel orderNo={orderNo} amount={null} currency={null} productName={null} />
    </>
  );
}
