import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { merchantDisputesPage } from "@/lib/console-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ merchantDisputesPage } />;
}
