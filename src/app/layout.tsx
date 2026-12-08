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
  title: "BASE RIDER · drive tokenized stocks on Base",
  description:
    "A racing, surfing and rhythm game on live tokenized stock prices. Free practice with no wallet; live, small capped spot swaps signed by your own wallet.",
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
