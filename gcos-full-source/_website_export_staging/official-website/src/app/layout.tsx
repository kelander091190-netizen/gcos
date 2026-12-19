import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GCOS · 全球创作者商业操作系统",
  description:
    "Global Commerce OS —— 面向数字商品与数字服务创作者的商业操作系统（演示环境）",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
