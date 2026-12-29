import "./globals.css";
import type { Metadata, Viewport } from "next";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  title: "Boardly", description: "Digital menu boards for every store",
  // Add to Home Screen on an iPad or iPhone opens the dashboard full screen, as an app
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-180.png" },
  appleWebApp: { capable: true, title: "Boardly", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
  // iPads turn serial numbers and prices into phone links
  formatDetection: { telephone: false, date: false, address: false, email: false },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#1b1b1e" }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* light / dark look from Profile & settings, before the first paint */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
