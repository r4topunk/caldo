import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";

/**
 * Loading state of /feed (the Suspense fallback): the screen's geometry (title, bar, comfortable
 * rows) with still bars, no shimmer. The words "carregando…" carry the state; the bars are
 * decorative.
 */
export function FeedSkeleton({ locale }: { locale: Locale }) {
  const m = messages(locale).feed;
  return (
    <div className="atv" aria-busy="true">
      <p role="status" className="vh">
        {m.loading}
      </p>
      <header className="atv-head" aria-hidden="true">
        <h1>{m.title}</h1>
        <p className="sub">{m.loadingShort}</p>
      </header>
      <div className="filters" aria-hidden="true">
        <div className="abar">
          <span className="sk" style={{ flex: "1 1 auto", height: 32 }} />
          <span className="sk" style={{ width: 196, height: 32 }} />
        </div>
      </div>
      <div className="evtl" aria-hidden="true">
        <section className="evday">
          <div className="dh">
            <span className="sk" style={{ width: 64, height: 20, margin: "4px 0" }} />
          </div>
          <ol className="evs">
            {[72, 58, 80, 64, 50].map((w, i) => (
              <li key={i} className="ev">
                <div className="meta">
                  <span className="sk" style={{ width: 84, height: 22 }} />
                  <span className="sk" style={{ width: 96, height: 12, margin: "4px 0" }} />
                </div>
                <div className="bd">
                  <span className="sk" style={{ width: `${w}%`, height: 12, margin: "5px 0" }} />
                  <span className="sk" style={{ width: `${w - 20}%`, height: 10, margin: "6px 0" }} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
