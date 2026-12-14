import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { merchantFilesPage } from "@/lib/console-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ merchantFilesPage } />;
}
