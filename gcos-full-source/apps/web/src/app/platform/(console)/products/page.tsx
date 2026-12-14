import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { modProductsPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ modProductsPage } />;
}
