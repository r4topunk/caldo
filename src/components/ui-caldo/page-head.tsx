import type { ReactNode } from "react";

/** Screen title row (app-v3.html `.head`): optional mark before the title, muted sub, right-hand `end`. */
export function PageHead({
  title,
  mark,
  sub,
  end,
}: {
  title: ReactNode;
  mark?: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="head">
      <h1>
        {mark}
        {title}
      </h1>
      {sub ? <span className="sub">{sub}</span> : null}
      {end ? <div className="end">{end}</div> : null}
    </div>
  );
}
