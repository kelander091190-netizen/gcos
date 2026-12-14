import type { Metadata } from "next";
import { FaqList } from "@/components/marketing/FaqList";

export const metadata: Metadata = { title: "常见问题 · GCOS" };

export default function FaqPage() {
  return (
    <section className="bg-white py-16 lg:py-24">
      <FaqList />
    </section>
  );
}
