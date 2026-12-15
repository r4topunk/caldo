/**
 * Status requirements (spec "Status rules", P13). Pure: given the card state, the target status
 * and the provided fields, returns the patch the server applies, or throws `missing_fields`
 * (every missing field at once) or `invalid_value`.
 *
 * Any transition is allowed when the target's requirements are met. Field names in `missing`
 * are the API names (`done_when`, `recheck_on`, ...) because agents read them.
 */
import { invalidValue, missingFields } from "./errors";
import { isIsoDay, isSize, SIZES, type Size, todayIn } from "./size";

export const STATUSES = ["inbox", "todo", "doing", "waiting", "done", "discarded"] as const;
export type Status = (typeof STATUSES)[number];

/** PT-BR labels for the UI event detail (components/feed/format.ts); error messages use the status value itself. */
export const STATUS_LABELS: Record<Status, string> = {
  inbox: "Entrada",
  todo: "A fazer",
  doing: "Fazendo",
  waiting: "Aguardando",
  done: "Feito",
  discarded: "Descartado",
};

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/** Fields a status can require, by API name. */
export type RequirementField =
  | "owner"
  | "done_when"
  | "waiting_for"
  | "recheck_on"
  | "evidence"
  | "size"
  | "reason";

/** Values the server sets on its own when entering a status. */
export type ServerSetField = "started_at" | "done_at" | "discarded_at";

export type StatusRequirement = {
  required: readonly RequirementField[];
  serverSets: readonly ServerSetField[];
};

/** The spec's table as data. `started_at` is set only the first time a card enters `doing`. */
export const STATUS_REQUIREMENTS: Record<Status, StatusRequirement> = {
  inbox: { required: [], serverSets: [] },
  todo: { required: ["owner"], serverSets: [] },
  doing: { required: ["owner", "done_when"], serverSets: ["started_at"] },
  waiting: { required: ["owner", "waiting_for", "recheck_on"], serverSets: [] },
  done: { required: ["owner", "evidence", "size"], serverSets: ["done_at"] },
  discarded: { required: ["reason"], serverSets: ["discarded_at"] },
};

/** Required on every create, before the target status requirements. */
export const CREATE_REQUIREMENTS = ["title", "project"] as const;

export const TITLE_MIN = 3;
export const TITLE_MAX = 120;

// ---------------------------------------------------------------- types

/** The card columns the status rules read. Keys match the Drizzle schema. */
export type CardState = {
  status: Status;
  ownerId: string | null;
  doneWhen: string | null;
  waitingFor: string | null;
  recheckOn: string | null;
  evidence: string | null;
  size: Size | null;
  startedAt: Date | null;
  doneAt: Date | null;
  discardedAt: Date | null;
};

/** Fields provided with a status change (`set_status`). Undefined, null or blank = not provided. */
export type StatusFields = {
  doneWhen?: string | null;
  waitingFor?: string | null;
  recheckOn?: string | null;
  evidence?: string | null;
  /** Unvalidated: unknown values throw `invalid_value`. */
  size?: string | null;
  reason?: string | null;
};

/** Patch the server applies to the card. Keys match the Drizzle schema, so it can be `set()` as is. */
export type CardPatch = {
  status: Status;
  ownerId?: string | null;
  doneWhen?: string;
  waitingFor?: string | null;
  recheckOn?: string | null;
  evidence?: string;
  size?: Size;
  startedAt?: Date;
  doneAt?: Date | null;
  discardedAt?: Date | null;
};

export type Clock = {
  /** Current instant. */
  now: Date;
  /** Organization timezone (IANA), used for "today". */
  timezone: string;
  /**
   * Instant written to `started_at`, `done_at` and `discarded_at`; defaults to `now`. The service
   * passes the end of the day the person named (`on`) when the work happened earlier.
   */
  at?: Date;
};

export type TransitionPlan = {
  from: Status;
  to: Status;
  patch: CardPatch;
  /** Discard reason, stored as the event body. Null for other targets. */
  reason: string | null;
};

// ---------------------------------------------------------------- helpers

function clean(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function parseStatus(value: string): Status {
  if (!isStatus(value)) {
    throw invalidValue(`Unknown status: ${value}. Use one of: ${STATUSES.join(", ")}.`);
  }
  return value;
}

function parseSize(value: string | undefined): Size | undefined {
  if (value === undefined) return undefined;
  if (!isSize(value)) {
    throw invalidValue(`Unknown size: ${value}. Use one of: ${SIZES.join(", ")}.`);
  }
  return value;
}

/** Trims and checks the 3–120 length. Returns the trimmed title or throws `invalid_value`. */
export function validateTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed.length < TITLE_MIN || trimmed.length > TITLE_MAX) {
    throw invalidValue(
      `The title must be ${TITLE_MIN} to ${TITLE_MAX} characters long (it has ${trimmed.length}).`,
    );
  }
  return trimmed;
}

/** `recheck_on` must be a real day, today or later in the organization timezone. */
export function validateRecheckOn(day: string, clock: Clock): string {
  if (!isIsoDay(day)) {
    throw invalidValue(`Invalid recheck_on: ${day}. Use the format YYYY-MM-DD.`);
  }
  const today = todayIn(clock.timezone, clock.now);
  if (day < today) {
    throw invalidValue(`recheck_on must be today or later (today is ${today}).`);
  }
  return day;
}

type Effective = {
  owner: string | null | undefined;
  done_when: string | undefined;
  waiting_for: string | undefined;
  recheck_on: string | undefined;
  evidence: string | undefined;
  size: string | undefined;
  reason: string | undefined;
};

function missingFor(target: Status, values: Effective): RequirementField[] {
  return STATUS_REQUIREMENTS[target].required.filter((field) => {
    const value = values[field];
    return value === null || value === undefined;
  });
}

/**
 * Builds the patch for entering `target` from `from`, given effective values.
 * Assumes requirements were checked.
 */
function buildPatch(
  from: Status | null,
  target: Status,
  provided: {
    doneWhen?: string;
    waitingFor?: string;
    recheckOn?: string;
    evidence?: string;
    size?: Size;
  },
  current: Pick<CardState, "startedAt" | "doneAt" | "discardedAt"> | null,
  now: Date,
): CardPatch {
  const patch: CardPatch = { status: target };

  if (provided.doneWhen !== undefined) patch.doneWhen = provided.doneWhen;
  if (provided.evidence !== undefined) patch.evidence = provided.evidence;
  if (provided.size !== undefined) patch.size = provided.size;

  if (target === "waiting") {
    if (provided.waitingFor !== undefined) patch.waitingFor = provided.waitingFor;
    if (provided.recheckOn !== undefined) patch.recheckOn = provided.recheckOn;
  } else if (from === "waiting") {
    // Leaving waiting clears what it was waiting for.
    patch.waitingFor = null;
    patch.recheckOn = null;
  }

  if (target === "doing" && !current?.startedAt) patch.startedAt = now;

  if (target === "done") {
    if (from !== "done" || !current?.doneAt) patch.doneAt = now;
  } else if (from === "done") {
    patch.doneAt = null;
  }

  if (target === "discarded") {
    if (from !== "discarded" || !current?.discardedAt) patch.discardedAt = now;
  } else if (from === "discarded") {
    patch.discardedAt = null;
  }

  return patch;
}

function missingMessage(prefix: string, missing: string[]): string {
  return `${prefix}, missing: ${missing.join(", ")}`;
}

// ---------------------------------------------------------------- status change

/**
 * Plans `set_status`. Provided fields win over the card's current values; requirements are
 * checked on the result. Throws `missing_fields` listing every missing field, or `invalid_value`.
 */
export function planStatusChange(
  current: CardState,
  target: string,
  fields: StatusFields,
  clock: Clock,
): TransitionPlan {
  const to = parseStatus(target);

  const doneWhen = clean(fields.doneWhen);
  const waitingFor = clean(fields.waitingFor);
  const recheckOn = clean(fields.recheckOn);
  const evidence = clean(fields.evidence);
  const sizeRaw = clean(fields.size);
  const reason = clean(fields.reason);

  const effective: Effective = {
    owner: current.ownerId,
    done_when: doneWhen ?? clean(current.doneWhen),
    waiting_for: waitingFor ?? clean(current.waitingFor),
    recheck_on: recheckOn ?? clean(current.recheckOn),
    evidence: evidence ?? clean(current.evidence),
    size: sizeRaw ?? current.size ?? undefined,
    reason,
  };

  const missing = missingFor(to, effective);
  if (missing.length > 0) {
    throw missingFields(missingMessage(`To move to ${to}`, missing), missing);
  }

  const size = parseSize(sizeRaw);
  if (to === "waiting") validateRecheckOn(effective.recheck_on as string, clock);

  return {
    from: current.status,
    to,
    patch: buildPatch(
      current.status,
      to,
      { doneWhen, waitingFor, recheckOn, evidence, size },
      current,
      clock.at ?? clock.now,
    ),
    reason: to === "discarded" ? (reason as string) : null,
  };
}

// ---------------------------------------------------------------- create

/** Input of `create_card`, after handles were resolved to user ids. */
export type CreateFields = {
  /** Project slug or id; only presence is checked here. */
  project?: string | null;
  title?: string | null;
  /** Defaults to the actor. */
  ownerId?: string | null;
  /** Defaults to the actor. */
  requesterId?: string | null;
  /** Defaults to `inbox`. */
  status?: string | null;
  definition?: string | null;
  doneWhen?: string | null;
  waitingFor?: string | null;
  recheckOn?: string | null;
  evidence?: string | null;
  size?: string | null;
  dueOn?: string | null;
};

export type CreateContext = Clock & {
  actorUserId: string;
  /** Client label of the actor, stored as `created_via`. */
  client: string;
};

/** Column values for the new card (project, number and ids of the row are set by the service). */
export type NewCardValues = {
  title: string;
  definition: string | null;
  status: Status;
  ownerId: string;
  requesterId: string;
  createdById: string;
  createdVia: string;
  doneWhen: string | null;
  waitingFor: string | null;
  recheckOn: string | null;
  evidence: string | null;
  size: Size | null;
  dueOn: string | null;
  startedAt: Date | null;
  doneAt: Date | null;
  discardedAt: Date | null;
};

export const DEFAULT_CREATE_STATUS: Status = "inbox";

/**
 * Plans `create_card`, including quick record (`status: "done"` in one call): same rules,
 * `title`, `project` and the target status requirements, all missing fields at once.
 * Creating a card already discarded is not possible (there is no reason field on create).
 */
export function planCreate(input: CreateFields, ctx: CreateContext): NewCardValues {
  const statusRaw = clean(input.status);
  const to = statusRaw === undefined ? DEFAULT_CREATE_STATUS : parseStatus(statusRaw);
  if (to === "discarded") {
    throw invalidValue("A card cannot be created already discarded.");
  }

  const title = clean(input.title);
  const project = clean(input.project);
  const ownerId = clean(input.ownerId) ?? ctx.actorUserId;
  const requesterId = clean(input.requesterId) ?? ctx.actorUserId;
  const doneWhen = clean(input.doneWhen);
  const waitingFor = clean(input.waitingFor);
  const recheckOn = clean(input.recheckOn);
  const evidence = clean(input.evidence);
  const sizeRaw = clean(input.size);

  const missing: string[] = [];
  if (title === undefined) missing.push("title");
  if (project === undefined) missing.push("project");
  missing.push(
    ...missingFor(to, {
      owner: ownerId,
      done_when: doneWhen,
      waiting_for: waitingFor,
      recheck_on: recheckOn,
      evidence,
      size: sizeRaw,
      reason: undefined,
    }),
  );
  if (missing.length > 0) {
    const prefix =
      to === DEFAULT_CREATE_STATUS
        ? "To create the card"
        : `To create the card in ${to}`;
    throw missingFields(missingMessage(prefix, missing), missing);
  }

  const validTitle = validateTitle(title as string);
  const size = parseSize(sizeRaw);
  if (to === "waiting") validateRecheckOn(recheckOn as string, ctx);
  const dueOn = clean(input.dueOn);
  if (dueOn !== undefined && !isIsoDay(dueOn)) {
    throw invalidValue(`Invalid due_on: ${dueOn}. Use the format YYYY-MM-DD.`);
  }

  const patch = buildPatch(
    null,
    to,
    { doneWhen, waitingFor, recheckOn, evidence, size },
    null,
    ctx.at ?? ctx.now,
  );

  return {
    title: validTitle,
    definition: clean(input.definition) ?? null,
    status: to,
    ownerId,
    requesterId,
    createdById: ctx.actorUserId,
    createdVia: ctx.client,
    doneWhen: patch.doneWhen ?? null,
    waitingFor: patch.waitingFor ?? null,
    recheckOn: patch.recheckOn ?? null,
    evidence: patch.evidence ?? null,
    size: patch.size ?? null,
    dueOn: dueOn ?? null,
    startedAt: patch.startedAt ?? null,
    doneAt: patch.doneAt ?? null,
    discardedAt: patch.discardedAt ?? null,
  };
}
