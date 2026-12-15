"use client";

import { usePathname } from "next/navigation";
import type { SidebarResponse } from "@/contracts";
import { HtmlLang, LocaleCookieSync } from "@/i18n/client";
import type { Locale } from "@/i18n/locale";
import { Sidebar } from "./sidebar";

/**
 * The sidebar with `aria-current` on the item for the current path, the page's `<html lang>` and
 * the locale cookie kept in step with the user's stored language. Render inside a Suspense.
 */
export function ActiveSidebar({ data, locale }: { data: SidebarResponse; locale: Locale }) {
  return (
    <>
      <HtmlLang locale={locale} />
      <LocaleCookieSync locale={locale} />
      <Sidebar data={data} path={usePathname()} locale={locale} />
    </>
  );
}
