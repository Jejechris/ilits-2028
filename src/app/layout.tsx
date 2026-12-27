import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "INI LHO ITS! 2028",
  description: "Platform operasional panitia INI LHO ITS! 2028.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "ILITS 2028",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0f1f38",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
