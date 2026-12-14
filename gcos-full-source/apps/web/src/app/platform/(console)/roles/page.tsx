import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { platformRolesPage } from "@/lib/console-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ platformRolesPage } />;
}
