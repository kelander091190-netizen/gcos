import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { auditPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ auditPage } />;
}
