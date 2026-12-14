import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { compliancePage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ compliancePage } />;
}
