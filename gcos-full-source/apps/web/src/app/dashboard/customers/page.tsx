import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { customersPage } from "@/lib/merchant-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ customersPage } />;
}
