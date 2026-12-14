import type { Metadata } from "next";
import { AuthForm } from "@/components/marketing/AuthForm";

export const metadata: Metadata = { title: "创建商户账户 · GCOS" };

export default function RegisterPage() {
  return (
    <section className="bg-surface-canvas py-16 lg:py-24">
      <div className="mx-auto px-5">
        <AuthForm mode="register" />
      </div>
    </section>
  );
}
