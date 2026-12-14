import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { riskPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ riskPage } />;
}
