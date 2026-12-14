import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { platformLedgerPage } from "@/lib/console-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ platformLedgerPage } />;
}
