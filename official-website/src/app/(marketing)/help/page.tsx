import type { Metadata } from "next";
import { HelpCenter } from "@/components/marketing/HelpCenter";

export const metadata: Metadata = { title: "帮助中心 · GCOS" };

export default function HelpPage() {
  return (
    <section className="bg-surface-canvas py-16 lg:py-24">
      <HelpCenter />
    </section>
  );
}
