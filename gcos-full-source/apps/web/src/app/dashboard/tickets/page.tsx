import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { merchantTicketsPage } from "@/lib/console-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ merchantTicketsPage } />;
}
