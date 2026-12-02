import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Boardly", description: "Digital menu boards for every store" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
