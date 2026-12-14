import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { storesPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ storesPage } />;
}
