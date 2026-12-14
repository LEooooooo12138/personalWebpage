import { NextResponse } from "next/server";
import { fallbackLang, getDisplayStatus, isLanguage } from "@/lib/i18n";

export function GET(request: Request) {
  const lang = new URL(request.url).searchParams.get("lang");
  return NextResponse.json(getDisplayStatus(isLanguage(lang) ? lang : fallbackLang, new Date()));
}
