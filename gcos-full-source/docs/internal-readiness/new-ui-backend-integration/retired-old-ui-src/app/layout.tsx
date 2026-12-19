import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'GCOS · 全球创作者商业作业系统',
  description: 'GCOS merchant workspace — store, catalog and digital delivery.',
};

// Read persisted theme before paint to avoid a flash of the wrong theme (FOUC).
// This is a stable inline script; it only touches document.documentElement.
const themeInit = `try{var t=localStorage.getItem('gcos-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t}}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
