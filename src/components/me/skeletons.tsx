import type { Locale } from "@/i18n/locale";
import { meWords } from "./words";

/**
 * Loading states of Meu dia, a person's page and Time (Suspense fallbacks): the page geometry with
 * still bars. The words carry the state; the bars are decorative.
 */
export function DaySkeleton({ title, locale }: { title?: string; locale: Locale }) {
  const m = meWords(locale).ui;
  return (
    <div aria-busy="true">
      <p role="status" className="vh">
        {m.loading}
      </p>
      <div className="head" aria-hidden="true">
        {title ? <h1>{title}</h1> : <span className="sk" style={{ width: 120, height: 22, margin: "4px 0" }} />}
        <span className="sub">{m.loadingShort}</span>
      </div>
      <div className="cols" aria-hidden="true">
        <div>
          {[3, 2].map((rows, g) => (
            <section className="grp" key={g}>
              <div className="grp-h">
                <span className="sk" style={{ width: 80, height: 12 }} />
              </div>
              <ul className="panel">
                {Array.from({ length: rows }, (_, i) => (
                  <li className="card" key={i}>
                    <span className="mk" />
                    <span className="sk" style={{ width: "60%", height: 12, margin: "5px 0" }} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div>
          <section className="grp">
            <div className="grp-h">
              <span className="sk" style={{ width: 100, height: 12 }} />
            </div>
            <div className="panel pad">
              <span className="sk" style={{ width: "80%", height: 12 }} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export function TeamSkeleton({ locale }: { locale: Locale }) {
  const m = meWords(locale).ui;
  return (
    <div aria-busy="true">
      <p role="status" className="vh">
        {m.loadingTeam}
      </p>
      <div className="head" aria-hidden="true">
        <h1>{m.team}</h1>
        <span className="sub">{m.loadingShort}</span>
      </div>
      <div className="panel tbl-p" aria-hidden="true">
        <table className="tbl">
          <tbody>
            {[0, 1, 2, 3].map((i) => (
              <tr key={i}>
                <td>
                  <span className="sk" style={{ width: 120, height: 12 }} />
                </td>
                <td>
                  <span className="sk" style={{ width: 220, height: 12 }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
