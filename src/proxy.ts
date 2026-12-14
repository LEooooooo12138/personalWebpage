import { NextResponse, type NextRequest } from "next/server";
import { fallbackLang, isLanguage } from "@/lib/i18n";

export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const cookie = request.cookies.get("lang")?.value;
  const lang = isLanguage(cookie) ? cookie : fallbackLang;
  url.pathname = `/${lang}${url.pathname === "/" ? "" : url.pathname}`;
  const response = NextResponse.rewrite(url);
  response.headers.append("Vary", "Cookie");
  return response;
}

export const config = {
  // Rewritten /en/* and /zh/* destinations must never be routed back to the public URL.
  matcher: ["/", "/skills", "/experience", "/projects", "/lab"],
};
