import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Mono, Inter, Plus_Jakarta_Sans } from "next/font/google";
import { headers } from "next/headers";
import { Analytics } from "@vercel/analytics/next";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { ThemeProvider } from "@/components/theme-provider";
import { SITE } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const plusJakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-plus-jakarta", display: "swap", weight: ["500", "600", "700"] });
// Keep Atkinson Hyperlegible Mono so 0/O and 1/I/l remain unmistakable in NDCs and HCPCS codes.
const atkinsonMono = Atkinson_Hyperlegible_Mono({
  subsets: ["latin"],
  variable: "--font-atkinson-mono",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["ui-monospace", "Menlo", "Consolas", "monospace"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name} — ${SITE.tagline}`, template: `%s · ${SITE.name}` },
  description: SITE.description,
  applicationName: SITE.name,
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: SITE.name, title: `${SITE.name} — ${SITE.tagline}`, description: SITE.description, url: "/", locale: "en_US" },
  twitter: { card: "summary_large_image", title: SITE.name, description: SITE.description },
  robots: { index: true, follow: true },
  formatDetection: { telephone: false, address: false, email: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfbfd" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1113" },
  ],
  width: "device-width",
  initialScale: 1,
};

function AeroNoiseOverlay() {
  return (
    <svg className="aero-noise" aria-hidden="true" width="100%" height="100%">
      <filter id="aero-grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" stitchTiles="stitch" />
      </filter>
      <rect width="100%" height="100%" filter="url(#aero-grain)" />
    </svg>
  );
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Reading the per-request nonce (set by src/proxy.ts) also makes every page render dynamically.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${plusJakarta.variable} ${atkinsonMono.variable}`}>
      <body className="flex min-h-dvh flex-col antialiased">
        <ThemeProvider nonce={nonce}>
          <AeroNoiseOverlay />
          <a
            href="#main"
            className="sr-only z-50 rounded-full bg-brand px-4 py-3 font-semibold text-white dark:text-paper-sunken focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            Skip to main content
          </a>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 focus:outline-none sm:px-6 lg:px-8">
            {children}
          </main>
          <SiteFooter />
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
