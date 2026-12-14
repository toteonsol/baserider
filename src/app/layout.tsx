import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "./providers";

// The Grand Prix type system, self-hosted (OFL, see public/fonts/LICENSE.md):
// Unbounded for display, Archivo for body, Geist Mono for telemetry only.
const unbounded = localFont({
  src: "../../public/fonts/unbounded.woff2",
  variable: "--font-unbounded",
  weight: "500 900",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
const archivo = localFont({
  src: "../../public/fonts/archivo.woff2",
  variable: "--font-archivo",
  weight: "400 900",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
const geistMono = localFont({
  src: "../../public/fonts/geist-mono.woff2",
  variable: "--font-geist-mono",
  weight: "400 700",
  display: "swap",
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
});

export const metadata: Metadata = {
  title: "BASE RIDER · ride stocks, climb the weekly board",
  description:
    "Ride tokenized stocks on Base, climb the Weekly Stock Cup, win prizes paid in stock. Bring your friends. The drive is the game; every fork is a real trade: buy, take profit, or open a fee lane (experimental). Sign in once, set a budget, then ride with no popups. Small, capped spot trades from your own Base Account. Not for US users.",
  applicationName: "Base Rider",
  appleWebApp: { capable: true, title: "Base Rider", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/192", apple: "/icons/180" },
};

export const viewport: Viewport = {
  themeColor: "#0a0b0d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${unbounded.variable} ${archivo.variable} ${geistMono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
