import type { Metadata } from "next";
import { ContactForm } from "@/components/marketing/ContactForm";

export const metadata: Metadata = { title: "联系我们 · GCOS" };

export default function ContactPage() {
  return (
    <section className="bg-surface-canvas py-16 lg:py-24">
      <ContactForm />
    </section>
  );
}
