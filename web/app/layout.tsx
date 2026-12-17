import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { DemoBanner } from "@/components/DemoBanner";
import { indexable, isDemo, siteUrl } from "@/lib/demo";
import { DEFAULT_THEME, THEME_COLORS, THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const DEMO_DESCRIPTION = "A demo of Stock A Day: one stock a day, told through its price, "
  + "filings, financial ratios and analytics. The companies and prices are simulated.";

export const metadata: Metadata = isDemo()
  ? {
      metadataBase: new URL(siteUrl()),
      title: { default: "Stock A Day (demo)", template: "%s · Stock A Day (demo)" },
      description: DEMO_DESCRIPTION,
      openGraph: { title: "Stock A Day (demo)", description: DEMO_DESCRIPTION, type: "website" },
    }
  : {
      title: { default: "Stock A Day", template: "%s · Stock A Day" },
      metadataBase: new URL(siteUrl()),
      description: "One NYSE stock a day, told through its price, filings and news.",
      ...(indexable() ? {} : { robots: { index: false, follow: false } }),
    };

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: THEME_COLORS[DEFAULT_THEME], // the <head> script switches it with the theme
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the <head> script sets data-theme before React loads.
    <html lang="en" data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        {/* Applies the visitor's saved color theme before the first paint (lib/theme.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {isDemo() && <DemoBanner />}
        {children}
        {/* Page views for Vercel Web Analytics (no cookies); a no-op outside Vercel. */}
        <Analytics />
      </body>
    </html>
  );
}
