import { notFound } from "next/navigation";
import { isLanguage, type Language } from "./i18n";

export type LocalizedPageProps = { params: Promise<{ lang: string }> };

export async function getServerLang(params: LocalizedPageProps["params"]): Promise<Language> {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return lang;
}
