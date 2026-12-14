import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { notificationsPage } from "@/lib/merchant-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ notificationsPage } />;
}
