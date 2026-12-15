import { Suspense, type ReactNode } from "react";
import { getDb } from "@/db/client";
import { currentUser } from "@/app/_lib/session";
import { SidebarFallback } from "@/components/fallbacks";
import { ActiveSidebar } from "@/components/shell/active-sidebar";
import { Sidebar } from "@/components/shell/sidebar";
import { getLocale } from "@/i18n/server";
import { getSidebar } from "@/services/sidebar";

async function SidebarWithData() {
  const [session, locale] = await Promise.all([currentUser(), getLocale()]);
  if (!session) return <Sidebar data={null} path={null} locale={locale} />;
  const data = await getSidebar({ db: getDb(), actor: session.actor });
  return <ActiveSidebar data={data} locale={locale} />;
}

/**
 * Signed-in area (app-v3.html): sidebar plus the page column. The session is read behind a
 * Suspense boundary; the fallback is the sidebar without data. Pages render inside `.scr`.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="caldo">
      <Suspense fallback={<SidebarFallback />}>
        <SidebarWithData />
      </Suspense>
      <main className="main">
        <div className="scr">{children}</div>
      </main>
    </div>
  );
}
