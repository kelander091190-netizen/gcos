import { DisputeForm } from "@/components/buyer/DisputeForm";

export default async function DisputePage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  return <DisputeForm orderNo={orderNo} />;
}
