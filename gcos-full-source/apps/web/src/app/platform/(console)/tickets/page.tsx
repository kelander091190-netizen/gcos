import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { platformTicketsPage } from "@/lib/console-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ platformTicketsPage } />;
}
