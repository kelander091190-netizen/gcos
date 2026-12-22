import type { Metadata } from "next";
import { AuthForm } from "@/components/marketing/AuthForm";

export const metadata: Metadata = { title: "登录 · GCOS" };

export default function LoginPage() {
  return (
    <section className="bg-surface-canvas py-16 lg:py-24">
      <div className="mx-auto px-5">
        <AuthForm mode="login" />
      </div>
    </section>
  );
}
