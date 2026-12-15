/**
 * The /cards query lives in the URL (`/cards?q=build&status=doing&project=birch&workstream=app&owner=ralf&due=next7
 * &attention=1&sort=due&page=2`), so the page is server-rendered, linkable and works without JS.
 * Defaults are left out of the URL. Values are checked with the `CardQueryInput` contract; an
 * invalid one is dropped. Pure: safe on server and client.
 */
import {
  CardQueryInput,
  type CardQueryDue,
  type CardQuerySort,
  type CardQueryStatus,
} from "@/contracts";

export type CardsState = {
  q: string;
  status: CardQueryStatus;
  project: string | null;
  /** Only meaningful with a project. */
  workstream: string | null;
  owner: string | null;
  requester: string | null;
  due: CardQueryDue | null;
  attention: boolean;
  sort: CardQuerySort;
  page: number;
};

export const DEFAULT_CARDS_STATE: CardsState = {
  q: "",
  status: "open",
  project: null,
  workstream: null,
  owner: null,
  requester: null,
  due: null,
  attention: false,
  sort: "recent",
  page: 1,
};

type Params = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  const t = v?.trim();
  return t ? t : undefined;
}

function pick<T>(schema: { safeParse(v: unknown): { success: boolean; data?: T } }, value: unknown): T | null {
  if (value === undefined) return null;
  const r = schema.safeParse(value);
  return r.success ? (r.data as T) : null;
}

const shape = CardQueryInput.shape;
const name = (v: string | undefined) => v?.replace(/^@/, "").toLowerCase();

export function parseCardsParams(params: Params): CardsState {
  const page = Number(one(params.page));
  return {
    q: pick(shape.q, one(params.q)) ?? "",
    status: pick(shape.status, one(params.status)) ?? "open",
    project: pick(shape.project, name(one(params.project))) ?? null,
    workstream: pick(shape.workstream, one(params.workstream)?.toLowerCase()) ?? null,
    owner: pick(shape.owner, name(one(params.owner))) ?? null,
    requester: pick(shape.requester, name(one(params.requester))) ?? null,
    due: pick(shape.due, one(params.due)) ?? null,
    attention: one(params.attention) === "1",
    sort: pick(shape.sort, one(params.sort)) ?? "recent",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** The service input of a URL state. */
export function cardsQuery(s: CardsState): CardQueryInput {
  return {
    ...(s.q ? { q: s.q } : {}),
    status: s.status,
    ...(s.project ? { project: s.project } : {}),
    ...(s.project && s.workstream ? { workstream: s.workstream } : {}),
    ...(s.owner ? { owner: s.owner } : {}),
    ...(s.requester ? { requester: s.requester } : {}),
    ...(s.due ? { due: s.due } : {}),
    ...(s.attention ? { attention: true } : {}),
    sort: s.sort,
    page: s.page,
  };
}

export function cardsUrl(s: CardsState): string {
  const q = new URLSearchParams();
  if (s.q) q.set("q", s.q);
  if (s.status !== "open") q.set("status", s.status);
  if (s.project) q.set("project", s.project.toLowerCase());
  if (s.project && s.workstream) q.set("workstream", s.workstream);
  if (s.owner) q.set("owner", s.owner.toLowerCase());
  if (s.requester) q.set("requester", s.requester.toLowerCase());
  if (s.due) q.set("due", s.due);
  if (s.attention) q.set("attention", "1");
  if (s.sort !== "recent") q.set("sort", s.sort);
  if (s.page > 1) q.set("page", String(s.page));
  const qs = q.toString();
  return qs ? `/cards?${qs}` : "/cards";
}

/** True when anything but status, sort and page narrows the list. */
export function isFiltered(s: CardsState): boolean {
  return !!(s.q || s.project || s.workstream || s.owner || s.requester || s.due || s.attention);
}
