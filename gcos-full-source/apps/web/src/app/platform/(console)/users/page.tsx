import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { usersPage } from "@/lib/admin-pages";

export default function Page() {
  return <SimpleTablePageView cfg={ usersPage } />;
}
