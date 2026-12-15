/**
 * Meu dia and Time (docs/ui/ds/app-v3.html, A2, A8), the same services the pages call. Read-only:
 * `GET /me/day` never records a check-in. Mounted by api/index.ts at the API root.
 *
 * - `GET /me/day`: the viewer's page.
 * - `GET /people`: org members the viewer shares a readable project with.
 * - `GET /people/:handle/day`: a person's page; `not_found` without a shared project.
 */
import { Hono } from "hono";
import { PersonDayInput } from "@/contracts";
import { getRequestDb, requireActor, type AuthEnv } from "@/server/auth";
import { getMyDay, getPersonDay, listPeople } from "@/services/person-day";
import { onApiError, parse } from "./errors";

export const personDayApi = new Hono<AuthEnv>();

personDayApi.onError(onApiError);

personDayApi.get("/me/day", requireActor, async (c) =>
  c.json(await getMyDay({ db: getRequestDb(c), actor: c.get("actor") })),
);

personDayApi.get("/people", requireActor, async (c) =>
  c.json(await listPeople({ db: getRequestDb(c), actor: c.get("actor") })),
);

personDayApi.get("/people/:handle/day", requireActor, async (c) => {
  const input = parse(PersonDayInput, { handle: c.req.param("handle") });
  return c.json(await getPersonDay({ db: getRequestDb(c), actor: c.get("actor") }, input));
});
