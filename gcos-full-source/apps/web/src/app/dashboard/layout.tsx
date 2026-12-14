import { ConsoleShell } from "@/components/layout/ConsoleShell";

export default function MerchantLayout({ children }: { children: React.ReactNode }) {
  return <ConsoleShell workspace="merchant">{children}</ConsoleShell>;
}
