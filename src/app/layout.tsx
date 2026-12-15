import type { Metadata } from "next";
import "./globals.css";
import "./caldo.css";

export const metadata: Metadata = {
  title: "Caldo",
  description: "Coordenação entre pessoas e agentes.",
};

/**
 * Without JS the streamed Suspense content stays in hidden <div id="S:n"> blocks at the end of the
 * body (React reveals them with an inline script). This shows them in place of their fallbacks, so
 * pages render and their links work with JS off: the streamed sidebar moves to the top as a wrapping
 * row (body is a flex column), the page content gets the page column, the data-less sidebar and the
 * skeletons (`aria-busy`) are hidden, and a page whose whole column is a skeleton hides its <main>. The reveal sits in Tailwind's
 * `base` layer because preflight hides [hidden] with an !important rule in that layer.
 */
const NO_SCRIPT_CSS = `
@layer base { body > div[hidden][id^="S:"] { display: block !important; } }
.caldo:has(> aside.side[data-pending]) { display: block; min-height: 0; }
.caldo > aside.side[data-pending], main:has(> .scr > [aria-busy="true"]), [aria-busy="true"] { display: none; }
body > div[hidden][id^="S:"]:has(> aside.side) { order: -1; }
body > div[hidden][id^="S:"] > aside.side { position: static; height: auto; flex-direction: row; flex-wrap: wrap; border-right: 0; border-bottom: 1px solid var(--border); }
body > div[hidden][id^="S:"]:not(:has(> aside.side)) { width: 100%; max-width: 1080px; margin: 0 auto; padding: 26px 16px 64px; }
`;

/** System font stacks (globals.css): no web font is downloaded. The theme follows the system. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full">
      <body className="flex min-h-full flex-col">
        {children}
        <noscript>
          <style dangerouslySetInnerHTML={{ __html: NO_SCRIPT_CSS }} />
        </noscript>
      </body>
    </html>
  );
}
