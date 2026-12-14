import type { Metadata } from "next";
import { getServerLang, type LocalizedPageProps } from "@/lib/server-lang";
import { languages } from "@/lib/i18n";
import { LanguageProvider } from "@/components/language-provider";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { CursorLoader } from "@/components/cursor-loader";
import { ConsoleSuppressor } from "@/components/console-suppressor";

// Local variable fonts, with unicode-range subsets loaded only for glyphs on the page.
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/noto-serif-sc";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/playfair-display/wght-italic.css";
import "@/app/globals.css";

export const metadata: Metadata = {
  title: "Yuanle Yao | Personal Website",
  description:
    "Typography-driven portfolio with serif headings, golden accents, and thoughtful interactions.",
  icons: {
    icon: "/favicon.ico",
  },
};

export const dynamicParams = false;

export function generateStaticParams() {
  return languages.map((lang) => ({ lang }));
}

export default async function SiteLayout({
  children, params,
}: LocalizedPageProps & { children: React.ReactNode }) {
  const lang = await getServerLang(params);
  return (
    <html lang={lang} className="h-full antialiased">
      <body className="min-h-full">
        <LanguageProvider initialLang={lang}>
          <ConsoleSuppressor />
          <div id="cursor" aria-hidden="true" />
          <div id="cursor-dot" aria-hidden="true" />
          <section className="aurora" />
          <SiteNav />
          <main>{children}</main>
          <SiteFooter />
          <CursorLoader />
        </LanguageProvider>
      </body>
    </html>
  );
}
