import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { notificationsPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ notificationsPage } />;
}
