import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { SITES_VIEW_MODE_INIT_SCRIPT } from "@/lib/sites-view-mode";
import { APP_URL, SITE_DESCRIPTION } from "@/lib/seo";
import { SAME_AS } from "@/lib/product-facts";
import { JsonLd } from "@/components/json-ld";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "tiny.garden: turn Are.na channels into websites", template: "%s · tiny.garden" },
  description: SITE_DESCRIPTION,
  metadataBase: new URL(APP_URL),
  applicationName: "tiny.garden",
  openGraph: {
    title: "tiny.garden",
    description: SITE_DESCRIPTION,
    siteName: "tiny.garden",
    images: [{ url: "/api/og", width: 1200, height: 630 }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "tiny.garden",
    description: SITE_DESCRIPTION,
    images: ["/api/og"],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // suppressHydrationWarning: the inline script below sets data-sites-view before hydration.
    <html lang="en" className="scheme-light-dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SITES_VIEW_MODE_INIT_SCRIPT }} />
      </head>
      <body
        className={`${inter.className} flex min-h-screen w-full min-w-0 flex-col`}
      >
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                "@id": `${APP_URL}/#organization`,
                name: "tiny.garden",
                url: APP_URL,
                logo: `${APP_URL}/icon.svg`,
                sameAs: SAME_AS,
              },
              {
                "@type": "WebSite",
                "@id": `${APP_URL}/#website`,
                name: "tiny.garden",
                url: APP_URL,
                description: SITE_DESCRIPTION,
                publisher: { "@id": `${APP_URL}/#organization` },
              },
            ],
          }}
        />
        <Nav />
        <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">{children}</div>
        <Footer />
        {process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID ? (
          <Script
            src={process.env.NEXT_PUBLIC_UMAMI_URL || "https://cloud.umami.is/script.js"}
            strategy="afterInteractive"
            data-website-id={process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID}
          />
        ) : null}
      </body>
    </html>
  );
}
