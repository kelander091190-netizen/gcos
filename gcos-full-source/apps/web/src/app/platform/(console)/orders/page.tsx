import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { transactionsPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ transactionsPage } />;
}
