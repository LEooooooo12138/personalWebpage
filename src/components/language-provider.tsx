"use client";

import { createContext, useContext, type ReactNode } from "react";
import { messages, type Language } from "@/lib/i18n";

const LanguageContext = createContext<Language | null>(null);

export function LanguageProvider({
  children, initialLang,
}: {
  children: ReactNode;
  initialLang: Language;
}) {
  return <LanguageContext.Provider value={initialLang}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const lang = useContext(LanguageContext);
  if (lang === null) throw new Error("useLanguage must be used within LanguageProvider");

  function toggleLang() {
    const next = lang === "en" ? "zh" : "en";
    document.cookie = `lang=${next}; path=/; max-age=31536000; SameSite=Lax`;
    // Resolve the same public URL again, discarding previously prefetched translations.
    window.location.reload();
  }

  return { lang, m: messages[lang], toggleLang };
}
